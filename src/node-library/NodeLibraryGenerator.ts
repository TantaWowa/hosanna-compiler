import path from 'path';
import ts from 'typescript';
import { runtimeParameters } from '../typescript/runtime-parameters.js';
import { HsFile } from '../HsFile.js';
import { Program } from '../Program.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';

type NodeKind = 'node' | 'taskNode';

interface ExposedField {
  name: string;
  type: string;
}

interface ExposedFunctionParam {
  name: string;
  optional: boolean;
}

interface ExposedFunction {
  name: string;
  params: ExposedFunctionParam[];
}

interface NodeLibraryClass {
  kind: NodeKind;
  className: string;
  nodeName: string;
  extendsNode: string;
  fields: ExposedField[];
  functions: ExposedFunction[];
  hasStart: boolean;
}

const XML_SCRIPT_IMPORTS_PLACEHOLDER = '<!-- HOSANNA_SCRIPT_IMPORTS -->';
const NODE_LIBRARY_GENERATED_ROOT = 'components/hosanna/generated';
const NODE_LIBRARY_DESTINATION_ROOT = 'hosanna/generated';
const NODE_LIBRARY_BASE_CLASSES = new Set(['HsSGNode', 'HsSGTask']);
const NODE_LIBRARY_BASE_INTERFACES = new Set(['ISGNode', 'ISGNNode', 'ISGISGNodeField', 'SGNode']);
const LEGACY_MEMBER_DECORATORS = ['field', 'nodeFunction', 'sgTop', 'sgContextNode'];

// Names that collide with built-in SceneGraph members or the generated
// wrapper/web-mock contract. Declaring them on a TTop interface would shadow
// platform behavior (web) or duplicate built-in interface members (Roku).
// Keep in sync with hosanna-tools src/generation/node-library-generator.ts.
// 'run' is deliberately allowed — it is the task entry-point contract.
const RESERVED_NODE_MEMBER_NAMES = new Set([
  // lifecycle / wrapper contract
  'init', 'constructor', 'start', 'top', 'global',
  // built-in node fields
  'id', 'visible', 'opacity', 'translation', 'rotation', 'scale', 'focusable', 'focusedchild', 'change', 'childrencount',
  // task built-ins
  'control', 'state', 'functionname',
  // ifSGNodeDict / ifSGNodeChildren / ifSGNodeField surface
  'callfunc', 'findnode', 'issamenode', 'subtype', 'issubtype', 'parentsubtype', 'clone', 'threadinfo', 'getscene',
  'appendchild', 'appendchildren', 'insertchild', 'removechild', 'removechildindex', 'removechildren', 'getchild', 'getchildcount', 'getchildren', 'createchild', 'replacechild', 'reparent', 'getparent',
  'observefield', 'unobservefield', 'observefieldscoped', 'unobservefieldscoped',
  'setfield', 'getfield', 'hasfield', 'addfield', 'addfields', 'setfields', 'getfields', 'removefield', 'removefields', 'update', 'queuefields', 'signalbeacon', 'keys', 'items', 'getall', 'addreplace', 'count', 'delete',
  'setfocus', 'hasfocus', 'isinfocuschain',
  // web platform members
  'render', 'mount', 'unmount', 'setparent', 'div', 'children', 'parent',
]);

export function generateNodeLibraryWrappers(program: Program): void {
  if (program.config.sourceGenerationOptions.platform !== 'roku') {
    return;
  }

  if (program.config.libraryMode === 'code') {
    // code libraries expose classes/functions, not SceneGraph components —
    // warn if entry-point decorators are present, emit the usage README
    const codeClasses = collectNodeLibraryClasses(program);
    if (codeClasses.length > 0) {
      addDiagnostic(program, `libraryMode "code" does not generate SceneGraph wrappers — found @node/@taskNode on: ${codeClasses.map(c => c.className).join(', ')}. Build these as a "standalone" component library instead.`);
    }
    emitCodeLibraryReadme(program);
    return;
  }

  // any interface index from a previous run is stale - it is rebuilt lazily on
  // the first findInterfaceDeclaration call of this run
  interfaceIndex = undefined;
  const classes = collectNodeLibraryClasses(program);
  const seenNames = new Map<string, NodeLibraryClass>();
  removeGeneratedXmlScriptTemplates(program);

  for (const nodeClass of classes) {
    const key = nodeClass.nodeName.toLowerCase();
    if (seenNames.has(key)) {
      addDiagnostic(program, `Duplicate node library component name "${nodeClass.nodeName}".`);
      continue;
    }
    seenNames.set(key, nodeClass);

    const xmlPath = `${NODE_LIBRARY_GENERATED_ROOT}/${nodeClass.nodeName}.xml`;
    const brsPath = `${NODE_LIBRARY_GENERATED_ROOT}/${nodeClass.nodeName}.brs`;
    addGeneratedTextFile(program, xmlPath, createXml(nodeClass), `${NODE_LIBRARY_DESTINATION_ROOT}/${nodeClass.nodeName}.xml`);
    const wrapper = createBrs({ ...nodeClass, className: program.moduleManager.emittedClassName(nodeClass.className) });
    const wrapperFile = addGeneratedTextFile(program, brsPath, wrapper, `${NODE_LIBRARY_DESTINATION_ROOT}/${nodeClass.nodeName}.brs`);
    // every wrapper defines init() — mark it codebehind so script-import
    // injection links it ONLY into its own XML, never into sibling components
    // (duplicate init() definitions fail Roku compilation)
    (wrapperFile as unknown as Record<string, string>)['hs-codebehind-for'] = `${NODE_LIBRARY_DESTINATION_ROOT}/${nodeClass.nodeName}.xml`;
    addXmlScriptTemplate(program, xmlPath);
  }

  if (program.config.libraryMode === 'standalone') {
    emitStandaloneLibraryManifest(program, seenNames.size);
  }
}

/**
 * libraryMode: 'standalone' — the build is a publishable Roku component
 * library. The program is expected to contain only the library sources plus
 * the hosanna-core profile, so the standard scope-all script imports already
 * form the self-contained closure. This emits the package manifest.
 */
function emitStandaloneLibraryManifest(program: Program, nodeCount: number): void {
  const libraryName = program.config.libraryName;
  if (!libraryName) {
    addDiagnostic(program, `libraryMode "standalone" requires libraryName for the generated manifest.`);
    return;
  }
  if (nodeCount === 0) {
    addDiagnostic(program, `libraryMode "standalone" found no @node/@taskNode classes — the library would be empty.`);
    return;
  }

  const version = program.config.libraryVersion ?? '0.0.1';
  const [major = '0', minor = '0', build = '1'] = version.split('.');
  const manifest = [
    `title=${libraryName}`,
    `major_version=${major}`,
    `minor_version=${minor}`,
    `build_version=${build}`,
    'rsg_version=1.2',
    // REQUIRED: without this attribute the ComponentLibrary loader rejects
    // the package silently (loadStatus=failed, nothing on the 8085 console).
    // The value must match the ComponentLibrary node id consumers use.
    `sg_component_libs_provided=${libraryName}`,
    'hidden=1',
    '',
  ].join('\n');

  // srcPath is relative to outDir; the manifest belongs at the package root,
  // one level above the components/ tree the generated nodes live in.
  addGeneratedTextFile(program, 'manifest', manifest, '../manifest');
}

/**
 * libraryMode: 'code' — emit a consumer-facing README alongside the module
 * .brs files explaining scope requirements and initialization.
 */
function emitCodeLibraryReadme(program: Program): void {
  const rawName = program.config.libraryName;
  if (!rawName) {
    addDiagnostic(program, `libraryMode "code" requires libraryName (used to prefix module names and the lib init function).`);
    return;
  }
  const libName = rawName.replace(/[^a-zA-Z0-9_]/g, '_');
  const readme = [
    `# ${rawName} (Hosanna code library)`,
    '',
    'Plain BrightScript module files transpiled from TypeScript. Copy every',
    '`.brs` file in this folder into your project and `<script>`-import them',
    'into each component scope (or source/ for the main thread) that uses the',
    'library.',
    '',
    '## Requirements',
    '',
    '- **hosanna-core runtime**: exactly one `hs_bridge_core.brs` per component',
    '  scope. Hosanna apps already have it; plain channels should import the',
    '  copy shipped with this library once per scope.',
    '  Build the library and host with matching compiler versions. Libraries',
    '  that use explicit callback receivers require core ABI 2 or later.',
    `- **Initialize before use**: call \`${libName}_hs_lib_init()\` once per`,
    '  component scope (and once per Roku task thread) before constructing any',
    '  library class. It registers the library\'s reflection metadata via',
    '  `hs_registerReflectionData` and is idempotent.',
    '',
    '## Notes',
    '',
    `- All generated module names are prefixed with \`${libName}_\`, so this`,
    '  library cannot collide with your own transpiled modules or other',
    '  Hosanna code libraries in the same scope.',
    '- Class-name reflection keys are first-wins across libraries; use the',
    '  `"path,ClassName"` lookup form to disambiguate duplicates.',
    '- Treat `m.global` keys as a shared namespace — this library prefixes its',
    '  own.',
    '',
  ].join('\n');
  addGeneratedTextFile(program, 'CODE_LIBRARY_README.md', readme, 'CODE_LIBRARY_README.md');
}

function removeGeneratedXmlScriptTemplates(program: Program): void {
  program.config.sourceGenerationOptions.xmlScriptTemplates = (program.config.sourceGenerationOptions.xmlScriptTemplates ?? [])
    .filter(template => !template.path.startsWith(`${NODE_LIBRARY_GENERATED_ROOT}/`));
}

function forEachDeclaration(file: HsFile, handle: (node: ts.ClassDeclaration | ts.InterfaceDeclaration) => void) {
  function visit(node: ts.Node) {
    if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) handle(node);
    if (file.hasNestedTypes !== false) ts.forEachChild(node, visit);
  }
  for (const statement of file.tsSourceFile.statements) visit(statement);
}

function collectNodeLibraryClasses(program: Program): NodeLibraryClass[] {
  const nodeClasses: NodeLibraryClass[] = [];

  for (const file of Object.values(program.files)) {
    const sourceFile = file.tsSourceFile;
    if (!sourceFile || file.isExcludedFromPlatform || file.isNotWriting) {
      continue;
    }

    forEachDeclaration(file, node => {
      if (ts.isClassDeclaration(node) && node.name) {
        const classInfo = collectClass(program, node);
        if (classInfo) {
          nodeClasses.push(classInfo);
        } else {
          validateNoNodeLibraryMemberDecoratorsOutsideNodeClass(program, node);
        }
      }
    });
  }

  return nodeClasses;
}

function collectClass(program: Program, node: ts.ClassDeclaration): NodeLibraryClass | undefined {
  const classDecorator = getDecoratorCall(node, ['node', 'taskNode']);
  if (!classDecorator) {
    return undefined;
  }

  const nodeName = getStringArg(classDecorator.call, 0);
  if (!nodeName) {
    addDiagnostic(program, '@node/@taskNode requires a string component name.');
    return undefined;
  }

  const kind = classDecorator.name as NodeKind;
  const extendsNode = getStringArg(classDecorator.call, 1) ?? (kind === 'taskNode' ? 'Task' : 'Node');
  if (kind === 'taskNode' && extendsNode.toLowerCase() !== 'task') {
    addDiagnostic(program, `@taskNode("${nodeName}") must extend Task in the MVP.`);
    return undefined;
  }
  if (kind === 'node' && !['node', 'group'].includes(extendsNode.toLowerCase())) {
    addDiagnostic(program, `@node("${nodeName}") must extend Node or Group in the MVP; got "${extendsNode}". Other SceneGraph bases have no cross-platform emulation.`);
    return undefined;
  }

  const { fields, functions } = collectTopInterfaceContract(program, node);

  const reservedMembers = [...fields.map(field => field.name), ...functions.map(func => func.name)]
    .filter(name => RESERVED_NODE_MEMBER_NAMES.has(name.toLowerCase()));
  if (reservedMembers.length > 0) {
    addDiagnostic(program, `@node("${nodeName}") top interface declares reserved node member name(s): ${reservedMembers.join(', ')}. These collide with built-in SceneGraph members or the generated wrapper contract — rename them.`);
    return undefined;
  }

  let hasStart = false;
  let taskRun: ts.MethodDeclaration | undefined;

  for (const member of node.members) {
    if ((ts.isPropertyDeclaration(member) || ts.isMethodDeclaration(member)) && ts.isIdentifier(member.name)) {
      validateNoLegacyMemberDecorators(program, nodeName, member);
    }
    if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name) && member.name.text === 'start') {
      hasStart = true;
    }
    if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name) && member.name.text === 'run') {
      taskRun = member;
    }
  }

  validateClassImplementsInterfaceFunctions(program, nodeName, node, functions);
  if (kind === 'taskNode') {
    validateTaskRunMethod(program, nodeName, taskRun);
  }

  return {
    kind,
    className: node.name.text,
    nodeName,
    extendsNode,
    fields,
    functions,
    hasStart,
  };
}

function collectTopInterfaceContract(program: Program, node: ts.ClassDeclaration): Pick<NodeLibraryClass, 'fields' | 'functions'> {
  const topInterface = getTopInterfaceDeclaration(program, node);
  if (!topInterface) {
    addDiagnostic(program, `${node.name?.text ?? 'Node library class'} must extend HsSGNode<TTop> with a top interface.`);
    return { fields: [], functions: [] };
  }

  return collectInterfaceContract(program, topInterface, new Set());
}

function getTopInterfaceDeclaration(program: Program, node: ts.ClassDeclaration): ts.InterfaceDeclaration | undefined {
  for (const heritage of node.heritageClauses ?? []) {
    for (const type of heritage.types) {
      const baseName = getEntityName(type.expression);
      if (!baseName || !NODE_LIBRARY_BASE_CLASSES.has(baseName)) {
        continue;
      }

      const topType = type.typeArguments?.[0];
      if (!topType) {
        return undefined;
      }

      return findInterfaceDeclaration(program, getTypeReferenceName(topType));
    }
  }

  return undefined;
}

function collectInterfaceContract(
  program: Program,
  node: ts.InterfaceDeclaration,
  visited: Set<string>
): Pick<NodeLibraryClass, 'fields' | 'functions'> {
  const interfaceName = node.name.text;
  if (visited.has(interfaceName)) {
    return { fields: [], functions: [] };
  }
  visited.add(interfaceName);

  const fields: ExposedField[] = [];
  const functions: ExposedFunction[] = [];

  for (const heritage of node.heritageClauses ?? []) {
    for (const type of heritage.types) {
      const baseName = getEntityName(type.expression);
      if (!baseName || NODE_LIBRARY_BASE_INTERFACES.has(baseName)) {
        continue;
      }

      const baseInterface = findInterfaceDeclaration(program, baseName);
      if (baseInterface) {
        const inherited = collectInterfaceContract(program, baseInterface, visited);
        fields.push(...inherited.fields);
        functions.push(...inherited.functions);
      }
    }
  }

  for (const member of node.members) {
    if (ts.isPropertySignature(member) && ts.isIdentifier(member.name)) {
      const functionParams = member.type && getFunctionTypeParams(member.type);
      if (functionParams) {
        functions.push({ name: member.name.text, params: functionParams });
        continue;
      }

      const type = getXmlFieldType(member.type);
      if (!type) {
        addDiagnostic(program, `Unsupported XML field type "${member.type?.getText() ?? ''}" for ${interfaceName}.${member.name.text}.`);
      } else {
        fields.push({ name: member.name.text, type });
      }
    } else if (ts.isMethodSignature(member) && ts.isIdentifier(member.name)) {
      functions.push({
        name: member.name.text,
        params: getParameterNames(member.parameters),
      });
    }
  }

  return { fields, functions };
}

function validateClassImplementsInterfaceFunctions(
  program: Program,
  nodeName: string,
  node: ts.ClassDeclaration,
  functions: ExposedFunction[]
): void {
  for (const func of functions) {
    const member = node.members.find(member => ts.isMethodDeclaration(member) && ts.isIdentifier(member.name) && member.name.text === func.name);
    if (!member || !ts.isMethodDeclaration(member)) {
      addDiagnostic(program, `${nodeName}.${func.name} must be implemented by class ${node.name?.text ?? '<anonymous>'}.`);
      continue;
    }
    if (hasPrivateModifier(member) || hasStaticModifier(member)) {
      addDiagnostic(program, `${nodeName}.${func.name} must be a public instance method to be exposed as a node function.`);
    }
  }
}

function validateTaskRunMethod(program: Program, nodeName: string, runMethod: ts.MethodDeclaration | undefined): void {
  if (!runMethod) {
    addDiagnostic(program, `${nodeName} must implement public instance run() for @taskNode.`);
    return;
  }

  if (hasPrivateModifier(runMethod) || hasStaticModifier(runMethod)) {
    addDiagnostic(program, `${nodeName}.run must be a public instance method for @taskNode.`);
  }
}

function validateNoNodeLibraryMemberDecoratorsOutsideNodeClass(program: Program, node: ts.ClassDeclaration): void {
  for (const member of node.members) {
    if ((ts.isPropertyDeclaration(member) || ts.isMethodDeclaration(member)) && ts.isIdentifier(member.name)) {
      for (const decorator of LEGACY_MEMBER_DECORATORS) {
        if (hasDecorator(member, decorator)) {
          addDiagnostic(program, `@${decorator} can only be used by the legacy node-library prototype and is not valid in interface-driven node libraries.`);
        }
      }
    }
  }
}

function validateNoLegacyMemberDecorators(program: Program, nodeName: string, member: ts.PropertyDeclaration | ts.MethodDeclaration): void {
  for (const decorator of LEGACY_MEMBER_DECORATORS) {
    if (hasDecorator(member, decorator)) {
      addDiagnostic(program, `@${decorator} is not supported on ${nodeName}.${member.name.getText()}; define generated fields and functions on the HsSGNode<TTop> interface instead.`);
    }
  }
}

function createXml(nodeClass: NodeLibraryClass): string {
  const interfaceEntries = [
    ...nodeClass.fields.map(field => `        <field id="${field.name}" type="${field.type}" />`),
    ...nodeClass.functions.map(func => `        <function name="${func.name}" />`),
  ];
  if (nodeClass.kind === 'taskNode' && !nodeClass.functions.some(func => func.name === 'run')) {
    interfaceEntries.push('        <function name="run" />');
  }

  return [
    '<?xml version="1.0" encoding="UTF-8" ?>',
    `<component name="${nodeClass.nodeName}" extends="${nodeClass.extendsNode}">`,
    '    <interface>',
    ...interfaceEntries,
    '    </interface>',
    `    ${XML_SCRIPT_IMPORTS_PLACEHOLDER}`,
    '    <children />',
    '</component>',
    '',
  ].join('\n');
}

function createBrs(nodeClass: NodeLibraryClass): string {
  if (nodeClass.kind === 'taskNode') {
    return createTaskBrs(nodeClass);
  }
  return createNodeBrs(nodeClass);
}

function createNodeBrs(nodeClass: NodeLibraryClass): string {
  const lines = [
    'function init()',
    '    __hs_nodelib_bootstrapScope()',
    `    m.instance = __${nodeClass.className}_builder()`,
    // the builder alone skips field initializers — constructor() must run
    // before any member access (device-verified: skipping it leaves fields
    // invalid and crashes with "Interface not a member" on first use)
    '    m.instance.constructor()',
    '    m.instance.top = m.top',
    nodeClass.hasStart ? '    m.instance.start()' : '',
    'end function',
    '',
    ...createBootstrapScopeFunction(),
    ...nodeClass.functions.flatMap(func => createFunctionTunnel(func, 'm.instance')),
  ];

  return lines.filter((line, index, arr) => line !== '' || arr[index - 1] !== '').join('\n');
}

function createTaskBrs(nodeClass: NodeLibraryClass): string {
  return [
    'function init()',
    // @inject resolves EAGERLY in the builder on Roku — services must exist
    // in the render-thread scope before construction
    '    __hs_nodelib_bootstrapScope()',
    `    m.instance = __${nodeClass.className}_builder()`,
    '    m.instance.constructor()',
    '    m.instance.top = m.top',
    '    m.top.functionName = "run"',
    'end function',
    '',
    'function run()',
    // the Roku task thread has its own global AA — adopt the render scope's
    // container (stashed on component m) so the instance's injected services
    // and the settlement loop tick the SAME TimerService
    '    __hs_nodelib_bootstrapScope()',
    '    result = m.instance.run()',
    '    settled = __hs_nodelib_awaitSettled(result)',
    '    if settled.ok and m.top.hasField("output")',
    '        m.top.output = settled.value',
    '    end if',
    'end function',
    '',
    ...createBootstrapScopeFunction(),
    ...createAwaitSettledFunction(),
  ].join('\n');
}

/**
 * Node-library component scopes (and Roku task threads, which get a fresh
 * global AA) have no app bootstrap. Ensure hs core is initialized and the
 * services author code commonly @injects (systemService, timerService) exist
 * in this scope. Idempotent; resolved via reflection so the hosanna-core
 * profile supplies the classes.
 */
function createBootstrapScopeFunction(): string[] {
  return [
    'sub __hs_nodelib_bootstrapScope()',
    '    aa = GetGlobalAA()',
    '    if aa.__hs_class_registry = invalid then hs_core_init()',
    '    if aa.__hs_container = invalid',
    // component m is shared between the render thread (init) and the task
    // thread (run) — reuse the stashed container so both threads resolve the
    // same service instances
    '        if m.__hs_nodelib_container <> invalid',
    '            aa.__hs_container = m.__hs_nodelib_container',
    '        else',
    '            aa.__hs_container = {}',
    '        end if',
    '    end if',
    '    if aa.__hs_container.systemService = invalid',
    '        ctor = hs_getClassByName("RokuSystemService")',
    '        if ctor <> invalid then aa.__hs_container.systemService = ctor()',
    '    end if',
    '    if aa.__hs_container.timerService = invalid',
    '        ctor = hs_getClassByName("TimerService")',
    '        if ctor <> invalid then aa.__hs_container.timerService = ctor()',
    '    end if',
    '    m.__hs_nodelib_container = aa.__hs_container',
    'end sub',
    '',
  ];
}

/**
 * Settlement is exit: when run() returns a pending HsPromise, hold the task
 * thread open and drive TimerService until it settles — mirroring the web
 * mock contract. Fulfilled promises unwrap to their value; rejections log
 * and skip the output write.
 */
function createAwaitSettledFunction(): string[] {
  return [
    'function __hs_nodelib_awaitSettled(result as dynamic) as object',
    '    if type(result) <> "roAssociativeArray" then return { ok: true, value: result }',
    '    if not hs_isString(result.state) or not hs_isFunction(result["then"]) then return { ok: true, value: result }',
    '    timerService = invalid',
    '    systemService = invalid',
    '    aa = GetGlobalAA()',
    '    if aa.__hs_container <> invalid',
    '        timerService = aa.__hs_container.timerService',
    '        systemService = aa.__hs_container.systemService',
    '    end if',
    '    loopCount = 0',
    '    while result.state = "pending"',
    '        loopCount = loopCount + 1',
    `        if loopCount mod 512 = 1 then print "[node-library] awaiting promise settlement, state: "; result.state; " ticks: "; loopCount`,
    // systemService._tick advances the clock TimerService reads via now();
    // without it timers never fire (the app loop normally does this)
    '        if systemService <> invalid then systemService._tick(16)',
    '        if timerService <> invalid then timerService._tick(16)',
    '        sleep(16)',
    '    end while',
    '    if result.state = "fulfilled" then return { ok: true, value: result.value }',
    '    print "[node-library] task promise rejected: "; result.reason',
    '    return { ok: false, value: invalid }',
    'end function',
    '',
  ];
}

function createFunctionTunnel(func: ExposedFunction, instanceAccessor: string): string[] {
  const signatureArgs = func.params.map(param => param.optional ? `${param.name} = invalid` : param.name).join(', ');
  const callArgs = func.params.map(param => param.name).join(', ');
  return [
    `function ${func.name}(${signatureArgs})`,
    `    return ${instanceAccessor}.${func.name}(${callArgs})`,
    'end function',
    '',
  ];
}

function addGeneratedTextFile(program: Program, srcPath: string, contents: string, destinationPkgPath: string): HsFile {
  const file = new HsFile(srcPath, contents);
  file.globalFile = program.projectFile;
  file.isTextFile = true;
  file.needsTranpsile = false;
  file.isExcludedFromPlatform = false;
  file.isVirtual = true;
  file.resolvedSourcePath = srcPath;
  file.setDestinationPkgPath(destinationPkgPath);
  // outDir is the package components/ folder (matching the app build
  // convention) and destinationPkgPath is relative to it, so the on-disk
  // location must follow the destination — script imports are emitted as
  // pkg:/components/<destinationPkgPath>.
  file.setOutPath(path.resolve(program.config.outDir, destinationPkgPath));
  file.transpiledCode = contents;
  program.files[srcPath] = file;
  program.sourceGenerator.addNonTranspiledFile(file);
  return file;
}

function addXmlScriptTemplate(program: Program, path: string): void {
  const templates = program.config.sourceGenerationOptions.xmlScriptTemplates ?? [];
  if (!templates.some(template => template.path === path)) {
    templates.push({
      path,
      scriptPlaceholder: XML_SCRIPT_IMPORTS_PLACEHOLDER,
      scope: ['all'],
    });
  }
  program.config.sourceGenerationOptions.xmlScriptTemplates = templates;
}

// name -> first declaration found, in the same file/AST order the previous
// per-lookup walk used. Built lazily once per generation run instead of walking
// every file's AST on every lookup, which scales quadratically with @node classes.
let interfaceIndex: Map<string, ts.InterfaceDeclaration> | undefined;

function findInterfaceDeclaration(program: Program, name: string | undefined): ts.InterfaceDeclaration | undefined {
  if (!name) {
    return undefined;
  }

  if (!interfaceIndex) {
    const index = new Map<string, ts.InterfaceDeclaration>();
    for (const file of Object.values(program.files)) {
      const sourceFile = file.tsSourceFile;
      if (!sourceFile) {
        continue;
      }

      forEachDeclaration(file, node => {
        if (ts.isInterfaceDeclaration(node) && !index.has(node.name.text)) {
          index.set(node.name.text, node);
        }
      });
    }
    interfaceIndex = index;
  }

  return interfaceIndex.get(name);
}

function getXmlFieldType(type: ts.TypeNode | undefined): string | undefined {
  if (!type) {
    return undefined;
  }

  switch (type.kind) {
    case ts.SyntaxKind.StringKeyword:
    case ts.SyntaxKind.StringLiteral:
      return 'string';
    case ts.SyntaxKind.BooleanKeyword:
    case ts.SyntaxKind.TrueKeyword:
    case ts.SyntaxKind.FalseKeyword:
      return 'boolean';
    case ts.SyntaxKind.NumberKeyword:
      return 'float';
    case ts.SyntaxKind.AnyKeyword:
    case ts.SyntaxKind.UnknownKeyword:
    case ts.SyntaxKind.ObjectKeyword:
      return 'object';
  }

  if (ts.isArrayTypeNode(type) || ts.isTupleTypeNode(type)) {
    return 'array';
  }

  if (ts.isTypeLiteralNode(type)) {
    return 'assocarray';
  }

  if (ts.isUnionTypeNode(type)) {
    const concreteTypes = type.types.filter(type => type.kind !== ts.SyntaxKind.UndefinedKeyword && type.kind !== ts.SyntaxKind.NullKeyword);
    return concreteTypes.length === 1 ? getXmlFieldType(concreteTypes[0]) : undefined;
  }

  if (ts.isTypeReferenceNode(type)) {
    const typeName = getTypeReferenceName(type);
    const lowerTypeName = typeName?.toLowerCase();
    if (!lowerTypeName) {
      return undefined;
    }
    if (lowerTypeName === 'array' || lowerTypeName === 'readonlyarray') {
      return 'array';
    }
    if (lowerTypeName === 'record') {
      return 'assocarray';
    }
    if (lowerTypeName === 'object') {
      return 'object';
    }
    if (lowerTypeName === 'string') {
      return 'string';
    }
    if (lowerTypeName === 'boolean') {
      return 'boolean';
    }
    if (lowerTypeName === 'number') {
      return 'float';
    }
    if (lowerTypeName.endsWith('node')) {
      return 'node';
    }
  }

  return undefined;
}

function getFunctionTypeParams(type: ts.TypeNode): ExposedFunctionParam[] | undefined {
  if (ts.isFunctionTypeNode(type)) {
    return getParameterNames(type.parameters);
  }
  return undefined;
}

function getParameterNames(parameters: ts.NodeArray<ts.ParameterDeclaration>): ExposedFunctionParam[] {
  return runtimeParameters(parameters)
    .filter(param => ts.isIdentifier(param.name))
    .map(param => ({
      name: (param.name as ts.Identifier).text,
      optional: !!param.questionToken || !!param.initializer,
    }));
}

function getTypeReferenceName(type: ts.TypeNode): string | undefined {
  if (ts.isTypeReferenceNode(type)) {
    return getEntityName(type.typeName);
  }
  return undefined;
}

function getEntityName(expression: ts.EntityName | ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  if (ts.isQualifiedName(expression)) {
    return expression.right.text;
  }
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.name.text;
  }
  return undefined;
}

function getDecoratorCall(node: ts.Node, names: string[]): { name: string; call: ts.CallExpression } | undefined {
  const decorators = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
  for (const decorator of decorators ?? []) {
    const expression = decorator.expression;
    if (!ts.isCallExpression(expression)) {
      continue;
    }
    const name = getExpressionName(expression.expression);
    if (name && names.includes(name)) {
      return { name, call: expression };
    }
  }
  return undefined;
}

function hasDecorator(node: ts.Node, name: string): boolean {
  const decorators = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
  return (decorators ?? []).some(decorator => {
    const expression = decorator.expression;
    if (ts.isIdentifier(expression)) {
      return expression.text === name;
    }
    return ts.isCallExpression(expression) && getExpressionName(expression.expression) === name;
  });
}

function getExpressionName(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  if (ts.isPropertyAccessExpression(expression)) {
    return expression.name.text;
  }
  return undefined;
}

function getStringArg(call: ts.CallExpression, index: number): string | undefined {
  const arg = call.arguments[index];
  return arg && ts.isStringLiteralLike(arg) ? arg.text : undefined;
}

function hasPrivateModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(mod => mod.kind === ts.SyntaxKind.PrivateKeyword);
}

function hasStaticModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(mod => mod.kind === ts.SyntaxKind.StaticKeyword);
}

function addDiagnostic(program: Program, message: string): void {
  program.projectFile.addDiagnostic(DiagnosticMessages.invalidNodeLibraryDecoratorUsage(message) as any);
}

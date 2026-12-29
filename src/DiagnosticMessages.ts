import { type HsDiagnostic } from './interfaces.js';
import type { ClassDeclaration, SourceLocation } from './ir/index.js';
import { getRangeFromLoc, getRangeFromSourceLocation } from './utils.js';
import { ISourceLocation } from './HsFile.js';
import { DiagnosticSeverity } from './DiagnosticSeverity.js';

// Enum for diagnostic codes
export enum HsDiagnosticCode {
  GenericParserMessage = 'HS-1000',
  UnexpectedDeleteOperatorArgs = 'HS-1001',
  TooManyIfElseClauses = 'HS-1002',
  TooManySwitchStatements = 'HS-1003',
  CaseFoundWithoutSwitch = 'HS-1004',
  UnexpectedSpreadOperator = 'HS-1005',
  RestOperatorNotSupported = 'HS-1006',
  MissingFile = 'HS-1007',
  BrsRuntimeError = 'HS-1009',
  MalformedTranspileDirective = 'HS-1010',
  GeneralTranspilationWarning = 'HS-1011',
  NoExportAliasing = 'HS-1012',
  UnionExpressionOnlyInStatements = 'HS-1013',
  ForOfOnNonArray = 'HS-1014',
  CannotResolveStaticField = 'HS-1015',
  UnsupportedUseOfDeleteOperator = 'HS-1016',
  ModuleDeclarationNotSupported = 'HS-1017',
  TsModuleBlockNotSupported = 'HS-1018',
  OnlyBasicTypesSupportedForBinaryComparison = 'HS-1019',
  CaseInsensitiveClassCollision = 'HS-1020',
  CaseInsensitiveModuleItemCollision = 'HS-1021',
  NanKeywordNotSupported = 'HS-1022',
  ClosureVariableModification = 'HS-1023',
  FunctionExpressionOnAnonymousObject = 'HS-1024',
  FunctionReferenceOutsideModule = 'HS-1025',
  UnsupportedUpdateExpressionOperator = 'HS-1026',
  BrightscriptReservedWord = 'HS-1027',
  StructFunctionCall = 'HS-1028',
  CallOnAnonymousFunctionValueNotPermitted = 'HS-1029',
  IifeNotSupported = 'HS-1030',
  ComputedPropertyInObjectLiteral = 'HS-1031',
  AwaitExpressionNotSupported = 'HS-1032',
  ForInOnArray = 'HS-1033',
  MalformedTranspileDirectiveAtLeastOneArgRequired = 'HS-1010_1',
  MalformedTranspileDirectiveFirstArgMustBeStringLike = 'HS-1010_2',
  FoundFunctionDefinedAsAny = 'HS-1034',
  NestedLevelFunctionsNotSupported = 'HS-1035',
  LogicalExpressionExceedsLimit = 'HS-1036',
  RecursionPossibleInLogicalExpression = 'HS-1037',
  InfinityNotSupported = 'HS-1038',
  UnsupportedCompoundAssignmentOperator = 'HS-1039',
  ObjectDestructuringInUnsupportedContext = 'HS-1040',
  ArrayDestructuringInUnsupportedContext = 'HS-1041',
  SubOptimalArrayAccesss_ArrayWithStringKey = 'HS-1042',
  ArrayAccessWithNonNumericStringLiteral = 'HS-1042_1',
  SubOptimalArrayAccesss_UncommonAccess = 'HS-1043',
  SubOptimalArrayAccesss_AmbiguousAccess = 'HS-1044',
  JsonFunctionNotSupported = 'HS-1045',
  ConsoleFunctionNotSupported = 'HS-1046',
  ArrayFunctionNotSupported = 'HS-1047',
  StringStaticFunctionNotSupported = 'HS-1048',
  IsPrototypeOfExpectsExactlyOneArgument = 'HS-1049',
  ObjectFunctionNotSupported = 'HS-1050',
  ObjectStaticFunctionNotSupported = 'HS-1051',
  DateFunctionNotSupported = 'HS-1052',
  InterfaceNotFound = 'HS-1053',
  ObjectComparisonUsingIHsIdentifiable = 'HS-1054',
  HsConfigJsonHasSyntaxErrors = 'HS-1055',
  StaticMemberAccessWithThisNotSupported = 'HS-1056',
  GetterSetterMismatch = 'HS-1057',
  ObjectComparisonForKnownClasses = 'HS-1058',
  BooleanArrayAssignedFromAnyArray = 'HS-1059',
  TooManyNotsUnsupported = 'HS-1060',
  JsonImportsAreNotSupported = 'HS-1061',
  InlineClassNotAllowed = 'HS-1062',
  DuplicateClassName = 'HS-1063',
  NumberStaticFunctionNotSupported = 'HS-1064',
  EpisilonKeywordNotSupported = 'HS-1065',
  NumberIsNaNNotSupported = 'HS-1066',
  IsNaNUnreliable = 'HS-1067',
  BinaryExpressionNotSupported = 'HS-1068',
  PossibleArrayMethodInvocationOnAmiguousType = 'HS-1069',
  UnaryOperatorOnInvalidType = 'HS-1070',
  ArgumentBindingIsNotSuported = 'HS-1071',
  NonNullOperatorOnCallExpressionIsNotSupported = "HS-1072",
  VagueStateFieldUsage = 'HS-1073',
  UnhandledBinaryExpression = 'HS-1074',
  NumericLiteralExceedsMaxRokuSafeInt = 'HS-1075',
  FindNodeMethodUsage = 'HS-1076',
  ObjectPrototypeMethodNotSupported = 'HS-1077',
  OnNotificationInvalidArgumentCount = 'HS-1078',
  UnsupportedArrayPatternElementInClosure = 'HS-1079',
  InterfaceFieldNameIsNotAllowed = 'HS-1080',
  VagueComputedAccess = 'HS-1081',
  DateNotSupported = 'HS-1082',
  DateTypeNotSupported = 'HS-1083',
  DateStaticFunctionNotSupported = 'HS-1084',
  BufferApiNotSupported = 'HS-1085',
  CryptoApiNotSupported = 'HS-1086',
  HosannaTranspilerVersionMismatch = 'HS-1087',
  BuildTimeoutExceeded = 'HS-1088',
  ImportReferencesExcludedFile = 'HS-1089',
  TranspileError = 'HS-1090',
  ConditionalCompilationElseNotSupported = 'HS-1091',
  EnumMemberNotFound = 'HS-1092',
  UnsupportedSpreadOperator='HS-1093',
  AsyncFunctionPointerMustBeExported = 'HS-1094',
  UnsupportedRegexFlag = 'HS-1095',
  JsonStringifyReplacerNotSupported = 'HS-1096',
  JsonStringifySpaceNotSupported = 'HS-1097',
  ThisInNonArrowClosure = 'HS-1098',
  DateConvertedToHsDate = 'HS-1099',
  PromiseConvertedToHsPromise = 'HS-1100',
  PromiseStaticMethodNotSupported = 'HS-1101',
  PromiseNotSupported = 'HS-1102',
  TypeofOnBrsNodeMethodCausesCrash = 'HS-1103',
  ComparisonOfBrsNodeMethodCausesCrash = 'HS-1104',
  NanReturningFunctionDangerousOnRoku = 'HS-1105',
  StringMethodOnNonStringType = 'HS-1106',
  NumberMethodOnNonNumberType = 'HS-1107',
  MathFunctionNotSupported = 'HS-1108',
  StringInstanceMethodNotSupported = 'HS-1109',
  ArrayInstanceMethodNotSupported = 'HS-1110',
  VagueStructGetterAccess = 'HS-1111',
  TernaryIifeSlowPath = 'HS-1112',
  NullishCoalescingIifeSlowPath = 'HS-1113',
  SgnodeEqualityUsesHsEqual = 'HS-1114',
  NativeFunctionClosureOrVariadicInvocation = 'HS-1115',
  ClosureCapturesVariableBeforeAssignment = 'HS-1116',
  SymbolBasicSupportOnRoku = 'HS-1117',
  AnyEqualityUsesHsEqual = 'HS-1118',
  UnsignedRightShiftPolyfill = 'HS-1119',
  RokuCallFuncTooManyArguments = 'HS-1120',
  MemberAssignmentOnCallableReference = 'HS-1121',
  ForInOverSceneGraphNode = 'HS-1122',
  ForInRhsUnsupportedType = 'HS-1123',
  TypeofRokuGlobalFunction = 'HS-1124',
  StatementVoidExpressionErased = 'HS-1125',
  BitwiseOperatorPolyfill = 'HS-1126',
  LogicalCompoundAssignmentLowered = 'HS-1127',
  WeakMapConvertedToHsMap = 'HS-1128',
  NativeStaticFunctionReferenceNotSupported = 'HS-1129',
  DeprecatedInjectFlagDecorator = 'HS-1130',
  DeprecatedGetDebugFlagApi = 'HS-1131',
  SatisfiesExpressionErased = 'HS-1132',
  TopLevelRuntimeInNoModule = 'HS-1133',
  InvalidNodeLibraryDecoratorUsage = 'HS-1134',
  ArrowAssignedToMethodSignatureMember = 'HS-1135',
  MissingCoreRuntimeClass = 'HS-1136',
  BuildFlagHasNoValue = 'HS-1137',
  InterfaceFunctionPropertyDualDispatch = 'HS-1138',
  AssignmentExpressionValueNotSupported = 'HS-1139',
  PrivateClassMemberNotSupported = 'HS-1140',
  GeneratorFunctionNotSupported = 'HS-1141',
  BuildFlagRuntimeLookupNotSupported = 'HS-1142',
  AwaitInUnsupportedPosition = 'HS-1150',
  AwaitInLoopNotSupported = 'HS-1151',
  AwaitInSwitchNotSupported = 'HS-1152',
  AsyncFunctionExpressionNotSupported = 'HS-1154',
  AsyncFunctionUnsupportedFeature = 'HS-1155',
  AsyncFunctionTooComplex = 'HS-1156',
  SpreadCallArgumentNotSupported = 'HS-1157',
  ReuseClosuresRequiresRelease = 'HS-1158',
  ReuseClosuresInvalidMethod = 'HS-1159',
  IncompatibleOverrideRest = 'HS-1160',
  ObjectFromEntriesUnsupportedShape = 'HS-1161',
  ExplicitInputOmittedByTsConfig = 'HS-1162',
  UnsafeAnyOperation = 'HS-1163',
  NullArgumentToArrowDefault = 'HS-1164',
  UnresolvedSideEffectImport = 'HS-1165',
  ObjectIsUnsupported = 'HS-1166',
  AmbiguousStringConversion = 'HS-1167',
}

// Helper function to create diagnostics
function createDiagnosticHelper(
  message: string,
  code: number | string,
  severity: DiagnosticSeverity,
  loc: SourceLocation | ISourceLocation,
  useSourceLocation = false
): HsDiagnostic {
  return {
    message,
    code,
    severity,
    range: useSourceLocation ? getRangeFromSourceLocation(loc as ISourceLocation) : getRangeFromLoc(loc as SourceLocation),
    file: (loc as any).file,
  };
}

// Define the DiagnosticMessage namespace
export const DiagnosticMessages = {

  //Discouraged
  genericParserMessage(message: string): any {
    return createDiagnosticHelper(
      message,
      HsDiagnosticCode.GenericParserMessage,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  conditionalCompilationElseNotSupported(kind: 'else' | 'else if'): HsDiagnostic {
    return createDiagnosticHelper(
      `ConditionalCompilationElseNotSupported: ${kind} clauses are not supported for conditional compilation statements. Split into separate flag checks instead.`,
      HsDiagnosticCode.ConditionalCompilationElseNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  /** HS-1011: mixed build flags + runtime in `if` test (same code as GeneralTranspilationWarning for eslint/hs:disable parity). */
  mixedConditionalCompilationFlagsWithRuntime(): HsDiagnostic {
    return createDiagnosticHelper(
      `MixedConditionalCompilation: Conditional contains debug flags mixed with runtime expressions; cannot be resolved at build-time.`,
      HsDiagnosticCode.GeneralTranspilationWarning,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  topLevelRuntimeInNoModule(): HsDiagnostic {
    return createDiagnosticHelper(
      `TopLevelRuntimeInNoModule: Top-level runtime statements are not allowed in hs:no-module files because they emit invalid BrightScript file-scope code. Move this into a function or remove hs:no-module.`,
      HsDiagnosticCode.TopLevelRuntimeInNoModule,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  invalidNodeLibraryDecoratorUsage(message: string): HsDiagnostic {
    return createDiagnosticHelper(
      `InvalidNodeLibraryDecoratorUsage: ${message}`,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  missingCoreRuntimeClass(className: string, referencedFrom: string, severity: DiagnosticSeverity = DiagnosticSeverity.Warning): HsDiagnostic {
    return createDiagnosticHelper(
      `MissingCoreRuntimeClass: generated code in ${referencedFrom} resolves "${className}" at runtime, but no class with that name is in the build. ` +
      `This crashes late on device (hs_getStaticMemberByClassName returns a non-function). ` +
      `Include the class source, or set "includeHosannaCore": true to pull in the hosanna-core profile.`,
      HsDiagnosticCode.MissingCoreRuntimeClass,
      severity,
      createGenericLoc()
    );
  },

  interfaceFunctionPropertyDualDispatch(memberName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `InterfaceFunctionPropertyDualDispatch: '${memberName}' is a function-typed PROPERTY on an interface/type ` +
      `literal, so its runtime value can be a transpiled closure OR a plain class method; this call is emitted ` +
      `through hs_callable_invoke runtime dispatch (small per-call overhead). For hot paths, declare the member ` +
      `as a METHOD (${memberName}(...): T) and back it with a class or named function — method calls emit direct, ` +
      `dispatch-free BrightScript (HS-1135 guards arrow assignments to method members).`,
      HsDiagnosticCode.InterfaceFunctionPropertyDualDispatch,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  buildFlagHasNoValue(flagName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `BuildFlagHasNoValue: build flag "${flagName}" has no value in buildFlags, so it cannot be substituted ` +
      `and would reach BrightScript as an undefined variable. Add "${flagName.slice(2, -2)}" to buildFlags in your ` +
      `hsconfig, or rename the identifier if it is not a build flag (the __NAME__ convention is reserved for flags).`,
      HsDiagnosticCode.BuildFlagHasNoValue,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  buildFlagRuntimeLookupNotSupported(flagName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `BuildFlagRuntimeLookupNotSupported: "${flagName}" is a compile-time build directive. ` +
      `Reference it directly (for example, if (${flagName}) { ... }); do not use typeof or read it through ` +
      `globalThis/global. Runtime lookup bypasses compile-time substitution and can crash on Roku.`,
      HsDiagnosticCode.BuildFlagRuntimeLookupNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  //Discouraged
  unexpectedDeleteOperatorArgs(): HsDiagnostic {
    return createDiagnosticHelper(
      `delete operator cannot be used here`,
      HsDiagnosticCode.UnexpectedDeleteOperatorArgs,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  tooManyIfElseClauses(): HsDiagnostic {
    return createDiagnosticHelper(
      'TooManyIfElseClauses: Too many if clauses. BrightScript only supports up to 250 if else clauses.',
      HsDiagnosticCode.TooManyIfElseClauses,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  tooManySwitchStatements(): HsDiagnostic {
    return createDiagnosticHelper(
      'TooManySwitchStatements: Too many switch statements. BrightScript only supports up to 250 switch statements.',
      HsDiagnosticCode.TooManySwitchStatements,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  caseFoundWihtoutSwitch(): HsDiagnostic {
    return createDiagnosticHelper(
      'CaseFoundWithoutSwitch: Case statement found with no matching if',
      HsDiagnosticCode.CaseFoundWithoutSwitch,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  unexpectedSpreadOperator(): HsDiagnostic {
    return createDiagnosticHelper(
      'UnexpectedSpreadOperator: Unexpected spread operator',
      HsDiagnosticCode.UnexpectedSpreadOperator,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  getterSetterMismatch(): HsDiagnostic {
    return createDiagnosticHelper(
      'GetterSetterMismatch: Class member and interface have different definitions for this member. Hosanna roku requires that class members and interaces have the same definition (i.e. getter/setter or property) for this member across all classes and interfaces.',
      HsDiagnosticCode.GetterSetterMismatch,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  restOperatorNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'RestOperatorNotSupported: Rest operator is not supported',
      HsDiagnosticCode.RestOperatorNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  missingFile(path: string): HsDiagnostic {
    return createDiagnosticHelper(
      `MissingFile: Could not find file at path ${path}`,
      HsDiagnosticCode.MissingFile,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  brsRuntimeError(message: string): HsDiagnostic {
    return createDiagnosticHelper(
      `BrsRuntimeError: [BRS COMPILIATION OR RUNTIME ERROR]: '${message}'`,
      HsDiagnosticCode.BrsRuntimeError,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  malformedTranspileDirective(message: string): HsDiagnostic {
    return createDiagnosticHelper(
      `MalformedTranspileDirective: [MALFORMED TRANSPILER DIRECTIVE ERROR]: '${message}'`,
      HsDiagnosticCode.MalformedTranspileDirective,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  generalTranspilationWarning(message: string, loc: SourceLocation): HsDiagnostic {
    return createDiagnosticHelper(
      `GeneralTranspilationWarning: [GENERAL WARNING]: '${message}'`,
      HsDiagnosticCode.GeneralTranspilationWarning,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  deprecatedInjectFlagDecorator(): HsDiagnostic {
    return createDiagnosticHelper(
      'DeprecatedInjectFlagDecorator: @injectFlag is deprecated. Use @injectBuildConfig for build-config values.',
      HsDiagnosticCode.DeprecatedInjectFlagDecorator,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  deprecatedGetDebugFlagApi(): HsDiagnostic {
    return createDiagnosticHelper(
      'DeprecatedGetDebugFlagApi: AppUtils.getDebugFlag is deprecated. Use AppUtils.getBuildConfig for build-config values.',
      HsDiagnosticCode.DeprecatedGetDebugFlagApi,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  noExportAliasing(): HsDiagnostic {
    return createDiagnosticHelper(
      'NoExportAliasing: Export aliasing is not supported',
      HsDiagnosticCode.NoExportAliasing,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  unionExpressionOnlyInStatements(): HsDiagnostic {
    return createDiagnosticHelper(
      'UnionExpressionOnlyInStatements: ++ and -- are only allowed as statements, or on dotted gets (e.g. this.var++ or node.id++)',
      HsDiagnosticCode.UnionExpressionOnlyInStatements,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  forOfOnNonArray(): HsDiagnostic {
    return createDiagnosticHelper(
      'ForOfOnNonArray: For-Of on non-array',
      HsDiagnosticCode.ForOfOnNonArray,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  cannotResolveStaticField(): HsDiagnostic {
    return createDiagnosticHelper(
      'CannotResolveStaticField: Could not resolve module and class name for static field access',
      HsDiagnosticCode.CannotResolveStaticField,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  unsupportedUseOfDeleteOperator(): HsDiagnostic {
    return createDiagnosticHelper(
      'UnsupportedUseOfDeleteOperator: Unexpected argument type for delete operator',
      HsDiagnosticCode.UnsupportedUseOfDeleteOperator,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  moduleDeclarationNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'TypeScript namespaces are not supported.',
      HsDiagnosticCode.ModuleDeclarationNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  tsModuleBlockNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'TypeScript namespaces are not supported.',
      HsDiagnosticCode.TsModuleBlockNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  privateClassMemberNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'PrivateClassMemberNotSupported: Private class fields and methods are not supported.',
      HsDiagnosticCode.PrivateClassMemberNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  generatorFunctionNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'GeneratorFunctionNotSupported: Generator functions and yield expressions are not supported.',
      HsDiagnosticCode.GeneratorFunctionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  onlyBasicTypesSupportedForBinaryComparison(): HsDiagnostic {
    return createDiagnosticHelper(
      'OnlyBasicTypesSupportedForBinaryComparison: Only basic types (string, int, and bool) are supported for binary comparisons. You can make your data adhere do IHsIdentifiabiel (i.e. add _hid fileld), or compare any other uinique field to resolve this.',
      HsDiagnosticCode.OnlyBasicTypesSupportedForBinaryComparison,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  caseInsensitiveClassCollision(memberName: string, loc?: SourceLocation): HsDiagnostic {
    return createDiagnosticHelper(
      `CaseInsensitiveClassCollision: case-insensitive Class member naming collision detected for member "${memberName}". Class methods and fields must be case-insensitively unique.`,
      HsDiagnosticCode.CaseInsensitiveClassCollision,
      DiagnosticSeverity.Error,
      loc || createGenericLoc()
    );
  },

  caseInsensitiveModuleItemCollision(itemAlias: string): HsDiagnostic {
    return createDiagnosticHelper(
      `CaseInsensitiveModuleItemCollision: Module scoped declaration collision detected between for "${itemAlias}". Module level declarations must be case-insensitively unique.`,
      HsDiagnosticCode.CaseInsensitiveModuleItemCollision,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  nanKeywordNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'NaN: NaN keyword is not supported',
      HsDiagnosticCode.NanKeywordNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  closureVariableModification(): HsDiagnostic {
    return createDiagnosticHelper(
      'ClosureVariableModification: Closure variables cannot be modified. If you need to do this, hoist this variable into an object, and modify the object property instead',
      HsDiagnosticCode.ClosureVariableModification,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  closureCapturesVariableBeforeAssignment(): HsDiagnostic {
    return createDiagnosticHelper(
      'ClosureCapturesVariableBeforeAssignment: A closure cannot capture a variable that is assigned from the expression that contains it (e.g. const timerId = setTimeout(() => clearTimeout(timerId), 400)). At closure creation time the variable is uninitialized. Hoist onto an object: const ref = {}; ref.id = setTimeout(() => clearTimeout(ref.id), 400);',
      HsDiagnosticCode.ClosureCapturesVariableBeforeAssignment,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  functionExpressionOnAnonymousObject(): HsDiagnostic {
    return createDiagnosticHelper(
      'FunctionExpressionOnAnonymousObject: Function expressions are not allowed on anonymous objects - use () => instead, or create a variable with the function definition, assign it to your object, and then bind it',
      HsDiagnosticCode.FunctionExpressionOnAnonymousObject,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  thisInNonArrowClosure(): HsDiagnostic {
    return createDiagnosticHelper(
      'ThisInNonArrowClosure: `this` cannot be reliably used in non-arrow function closures. Use an arrow function `() => {}` or capture `this` explicitly: `const self = this;`. If using `.bind()`, `.call()`, or `.apply()` intentionally, suppress this error with `// hs:disable-next-line ThisInNonArrowClosure` and cast `this` as needed (e.g., `(this as MyClass)`) for correct getter/setter behavior.',
      HsDiagnosticCode.ThisInNonArrowClosure,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  functionReferenceOutsideModule(): HsDiagnostic {
    return createDiagnosticHelper(
      'FunctionReferenceOutsideModule: Variables which are function references are only allowed inside modules or classes',
      HsDiagnosticCode.FunctionReferenceOutsideModule,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  unsupportedUpdateExpressionOperator(): HsDiagnostic {
    return createDiagnosticHelper(
      'UnsupportedUpdateExpressionOperator: Update expression operator is not supported',
      HsDiagnosticCode.UnsupportedUpdateExpressionOperator,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  brightscriptReservedWord(word: string): HsDiagnostic {
    return createDiagnosticHelper(
      `BrightscriptReservedWord: The following word is a reserved word in Brightscript and cannot be used as a variable name: ${word}`,
      HsDiagnosticCode.BrightscriptReservedWord,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  structFunctionCall(): HsDiagnostic {
    return createDiagnosticHelper(
      'StructFunctionCall: You cannot set view struct properties from a function call, or variable assignment. You must set them in the constructor',
      HsDiagnosticCode.StructFunctionCall,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  callOnAnonymousFunctionValueNotPermitted(): HsDiagnostic {
    return createDiagnosticHelper(
      'CallOnAnonymousFunctionValueNotPermitted: Call on anonymous function value is not permitted. To remedy, ensure the call has type information, e.g. function(func: () => void) { func(); }',
      HsDiagnosticCode.CallOnAnonymousFunctionValueNotPermitted,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  arrowAssignedToMethodSignatureMember(memberName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ArrowAssignedToMethodSignatureMember: '${memberName}' is declared as an interface/type METHOD ` +
        `(e.g. ${memberName}(): T) but is implemented with an arrow function or function expression. On Roku ` +
        `the value becomes a closure object, while method call sites emit a direct ${memberName}() call, which ` +
        `crashes with "Function Call Operator ( ) attempted on non-function". Fix: declare the member as a ` +
        `function-typed PROPERTY (${memberName}: () => T) so call sites emit .call, OR back it with a class ` +
        `instance / named function declaration.`,
      HsDiagnosticCode.ArrowAssignedToMethodSignatureMember,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  asyncFunctionPointerMustBeExported(): HsDiagnostic {
    return createDiagnosticHelper(
      'AsyncFunctionPointerMustBeExported: AsyncFunctionPointer must reference an exported function. Inline, anonymous, or arrow functions are not supported. Export the function from a module and reference it by name.',
      HsDiagnosticCode.AsyncFunctionPointerMustBeExported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  iifeNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'IifeNotSupported: IIFE uses closure objects for scope capture. For better performance in hot paths, consider hoisting the function to a variable.',
      HsDiagnosticCode.IifeNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  computedPropertyInObjectLiteral(): HsDiagnostic {
    return createDiagnosticHelper(
      'ComputedPropertyInObjectLiteral: Computed property keys in object literals are only supported for enums and literals. Refactor code like: const b = MyEnum.Value; const a = { [b]: \'c\' } to const a = {}; a[b] = \'c\'. Code like const a = { [MyEnum.Value]: \'c\' } is supported',
      HsDiagnosticCode.ComputedPropertyInObjectLiteral,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  computedPropertyInObjectLiteralPerformance(): HsDiagnostic {
    return createDiagnosticHelper(
      'ComputedPropertyInObjectLiteral: Computed property keys in object literals emit slower code on Roku than literal keys. For better performance, prefer literal keys or enum values when possible. Use //hs: disable-next-line to suppress.',
      HsDiagnosticCode.ComputedPropertyInObjectLiteral,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  awaitExpressionNotSupported(enabled = false): HsDiagnostic {
    return createDiagnosticHelper(
      enabled
        ? 'AwaitExpressionNotSupported: Put await inside an async module function, instance method or arrow. For example, async function load() { return await read(); }'
        : 'AwaitExpressionNotSupported: Await expressions are not supported with async/await disabled. Set transpileOptions.enableAsyncAwait to true or use read().then(value => use(value)).',
      HsDiagnosticCode.AwaitExpressionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  asyncFunctionDisabled(): HsDiagnostic {
    return createDiagnosticHelper(
      'AsyncFunctionDisabled: An async function must return a promise even without await. Set transpileOptions.enableAsyncAwait to true or remove async and return a promise explicitly.',
      HsDiagnosticCode.AwaitExpressionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  awaitInUnsupportedPosition(position?: string): HsDiagnostic {
    const detail = position === 'OptionalCallExpression'
      ? 'An optional call may skip this await. Use an if/else branch, e.g. `if (callback) { callback(await read()); }`.'
      : position === 'AssignmentPattern'
        ? 'A binding default cannot suspend. Use a temporary and an explicit check, e.g. `let { value } = await read(); if (value === undefined) value = await fallback();`.'
        : 'This expression cannot suspend. Use a temporary where the await should run, e.g. `const value = await read(); return value + 1;`.';
    return createDiagnosticHelper(
      `AwaitInUnsupportedPosition: ${detail}`,
      HsDiagnosticCode.AwaitInUnsupportedPosition,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  awaitInLoopNotSupported(position: 'loop' | 'header' | 'for-await-of' = 'loop'): HsDiagnostic {
    return createDiagnosticHelper(
      position === 'header'
        ? 'AwaitInLoopNotSupported: Keep loop initializers, tests and updates synchronous. Move the await into the loop body or before the loop.'
        : position === 'for-await-of'
          ? 'AwaitInLoopNotSupported: for-await-of requires an AsyncIterable or async generator. For arrays, use a for-of loop or build a promise chain in a synchronous loop.'
          : 'AwaitInLoopNotSupported: This loop cannot suspend. Use a for-of loop or build a promise chain in a synchronous loop, e.g. `for (const item of items) { chain = chain.then(() => load(item)); } await chain;`.',
      HsDiagnosticCode.AwaitInLoopNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  awaitInSwitchNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'AwaitInSwitchNotSupported: await inside switch statements is not yet supported. Restructure the switch as if/else, or move the await above the switch: `const r = await x; switch (...) { ... }`.',
      HsDiagnosticCode.AwaitInSwitchNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  asyncFunctionExpressionNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'AsyncFunctionExpressionNotSupported: Use an async arrow or a named module function in place of an async function expression, e.g. `async function load() { return await read(); }` and `onMount(load)`.',
      HsDiagnosticCode.AsyncFunctionExpressionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  asyncFunctionUnsupportedFeature(detail: string): HsDiagnostic {
    return createDiagnosticHelper(
      `AsyncFunctionUnsupportedFeature: ${detail}`,
      HsDiagnosticCode.AsyncFunctionUnsupportedFeature,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  spreadCallArgumentNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'SpreadCallArgumentNotSupported: spreading into a fixed-arity call is only supported for a single trailing spread of a plain array variable or array literal, when the callee’s parameter count is statically known. Assign the spread source to a const first (const a = expr; fn(...a)), pass the arguments explicitly, or make the target function variadic (...args).',
      HsDiagnosticCode.SpreadCallArgumentNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  asyncFunctionTooComplex(blockCount: number): HsDiagnostic {
    return createDiagnosticHelper(
      `AsyncFunctionTooComplex: this async function lowers to ${blockCount} state-machine blocks, which exceeds the supported limit of 200. Split the function into smaller async functions.`,
      HsDiagnosticCode.AsyncFunctionTooComplex,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  forInOnArray(): HsDiagnostic {
    return createDiagnosticHelper(
      'ForInOnArray: Using "for...in" over an array is discouraged. Use "for...of" for values or a numeric "for" loop for indices.',
      HsDiagnosticCode.ForInOnArray,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  forInOverSceneGraphNode(): HsDiagnostic {
    return createDiagnosticHelper(
      'ForInOverSceneGraphNode: This for-in lowers to iterating keys from roSGNode.getFields() on Roku, which lists SceneGraph field names. That may not match JavaScript for-in enumeration (order, prototypes, descriptors). Prefer explicit field access or a plain associative array when you need JS-like semantics.',
      HsDiagnosticCode.ForInOverSceneGraphNode,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  forInRhsUnsupportedType(): HsDiagnostic {
    return createDiagnosticHelper(
      'ForInRhsUnsupportedType: This for-in right-hand side type is not a supported plain object/string pattern for Roku. At runtime the value is passed through hs_for_in_rhs(); unsupported values become an empty iteration. Use a Record/object, string, or a SceneGraph node type (with the getFields caveat), or refactor.',
      HsDiagnosticCode.ForInRhsUnsupportedType,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  malformedTranspileDirective_atLeastOneArgRequired(): HsDiagnostic {
    return createDiagnosticHelper(
      'MalformedTranspileDirective: [MALFORMED TRANSPILER DIRECTIVE ERROR]: AtLeastOneArgRequired: HS-native_roku() must have at least one argument',
      HsDiagnosticCode.MalformedTranspileDirectiveAtLeastOneArgRequired,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  malformedTranspileDirective_firstArgMustBeStringLike(): HsDiagnostic {
    return createDiagnosticHelper(
      'MalformedTranspileDirective: [MALFORMED TRANSPILER DIRECTIVE ERROR]: FirstArgMustBeStringLike: HS-native_roku() first argument must be a string or string literal',
      HsDiagnosticCode.MalformedTranspileDirectiveFirstArgMustBeStringLike,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  nullArgumentToArrowDefault(): HsDiagnostic {
    return createDiagnosticHelper(
      'NullArgumentToArrowDefault: An arrow parameter default cannot distinguish null from undefined on Roku. Handle null before the call or pass undefined to use the default.',
      HsDiagnosticCode.NullArgumentToArrowDefault,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  unsafeAnyOperation(operation: string): HsDiagnostic {
    return createDiagnosticHelper(
      `UnsafeAnyOperation: Unsafe ${operation} on a value of type 'any'. Narrow the value or give it a known type before this operation.`,
      HsDiagnosticCode.UnsafeAnyOperation,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  foundFunctionDefinedAsAny(): HsDiagnostic {
    return createDiagnosticHelper(
      'FoundFunctionDefinedAsAny: Found a Function type defined as any.',
      HsDiagnosticCode.FoundFunctionDefinedAsAny,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  nestedLevelFunctionsNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'NestedLevelFunctionsNotSupported: Nested function declarations are not supported. Create a module level function, a variable, arrow function, or class method instead. e.g. let myFunc = function() or let myFunc = () => or class MyClass { myFunc() } or function myFunc(), in the same scope as the parent function (i.e. at module level).',
      HsDiagnosticCode.NestedLevelFunctionsNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  logicalExpressionExceedsLimit(score: number, limit: number): HsDiagnostic {
    return createDiagnosticHelper(
      `LogicalExpressionExceedsLimit: Estimated generated BrightScript complexity ${score} reaches or exceeds the conservative Roku limit of ${limit}. Split the expression into sequential guards or move array and object literals into variables.`,
      HsDiagnosticCode.LogicalExpressionExceedsLimit,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  infinityNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'InfinityNotSupported: Infinity is not supported in BrightScript and is transpiled as MAXINT (2147483647).',
      HsDiagnosticCode.InfinityNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  recursionPossibleInLogicalExpression(): HsDiagnostic {
    return createDiagnosticHelper(
      'RecursionPossibleInLogicalExpression: Function call detected in short circuit logic assignment. Please ensure these calls will not result in recursion to avoid side-effects. If recursion cannot be avoided, please rewrite this statement. We already have a fix for this, being tested now.',
      HsDiagnosticCode.RecursionPossibleInLogicalExpression,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  unsupportedCompoundAssignmentOperator(operator: string): HsDiagnostic {
    return createDiagnosticHelper(
      `UnsupportedCompoundAssignmentOperator: The operator ${operator} is not supported in BrightScript.`,
      HsDiagnosticCode.UnsupportedCompoundAssignmentOperator,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  objectDestructuringInUnsupportedContext(nodeType: string): HsDiagnostic {
    return createDiagnosticHelper(
      `Object destructuring is not supported in this context. 'nodeType: ' ${nodeType} `,
      HsDiagnosticCode.ObjectDestructuringInUnsupportedContext,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  arrayDestructuringInUnsupportedContext(nodeType: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ArrayDestructuringInUnsupportedContext: Array destructuring is not supported in this context. 'nodeType: ' ${nodeType} `,
      HsDiagnosticCode.ArrayDestructuringInUnsupportedContext,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  SubOptimalArrayAccesss_ArrayWithStringKey(): HsDiagnostic {
    return createDiagnosticHelper(
      'SubOptimalArrayAccesss_ArrayWithStringKey: Accessing array with string key; coercing to number at runtime. Consider using an integer.',
      HsDiagnosticCode.SubOptimalArrayAccesss_ArrayWithStringKey,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  arrayAccessWithNonNumericStringLiteral(): HsDiagnostic {
    return createDiagnosticHelper(
      'ArrayAccessWithNonNumericStringLiteral: Cannot access array with non-numeric string literal. Arrays must be accessed with numeric indices. Use a numeric literal (e.g., arr[0]) or a numeric variable instead.',
      HsDiagnosticCode.ArrayAccessWithNonNumericStringLiteral,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  SubOptimalArrayAccesss_UncommonAccess(): HsDiagnostic {
    return createDiagnosticHelper(
      'SubOptimalArrayAccesss_UncommonAccess: Accessing object with numeric key; coercing to string at runtime. Consider using a string key.',
      HsDiagnosticCode.SubOptimalArrayAccesss_UncommonAccess,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  objectComparisonForKnownClasses(): HsDiagnostic {
    return createDiagnosticHelper(
      'objectComparisonForKnownClasses: Comparing Objects is not supported; but these 2 objects are both instances of known classes in your code base, which implicitly conform to IHsIdentifiable, so using _hid comparison to compare them.',
      HsDiagnosticCode.ObjectComparisonForKnownClasses,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  objectComparisonUsingIHsIdentifiable(): HsDiagnostic {
    return createDiagnosticHelper(
      'ObjectComparisonUsingIHsIdentifiable: Comparing Objects is not supported; but these 2 objects both conform to IHsIdentifiable, so using _hid comparison to compare them.',
      HsDiagnosticCode.ObjectComparisonUsingIHsIdentifiable,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  staticMemberAccessWithThisNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `StaticMemberAccessWithThisNotSupported: Unable to resolve class reference for static member access with "this" keyword: Please use ClassName.staticVariable instead of this.staticVariable`,
      HsDiagnosticCode.StaticMemberAccessWithThisNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  SubOptimalArrayAccesss_AmbiguousAccess(): HsDiagnostic {
    return createDiagnosticHelper(
      'SubOptimalArrayAccesss_AmbiguousAccess: Ambiguous member access; using hs_safeKey for runtime key resolution. Specify types for better performance.',
      HsDiagnosticCode.SubOptimalArrayAccesss_AmbiguousAccess,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  jsonFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `JsonFunctionNotSupported: JSON function "${name}" is not supported`,
      HsDiagnosticCode.JsonFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  hsConfigJsonHasSyntaxErrors(errors: string): HsDiagnostic {
    return createDiagnosticHelper(
      `HsConfigJsonHasSyntaxErrors: errors detected in hsconfig project, json file:\n ${errors}`,
      HsDiagnosticCode.HsConfigJsonHasSyntaxErrors,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  consoleFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ConsoleFunctionNotSupported: console function "${name}" is not supported`,
      HsDiagnosticCode.ConsoleFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  arrayFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ArrayFunctionNotSupported: array function "${name}" is not supported`,
      HsDiagnosticCode.ArrayFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  mathFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `MathFunctionNotSupported: Math.${name} is not supported on Roku. Use a polyfilled alternative or avoid.`,
      HsDiagnosticCode.MathFunctionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  stringStaticFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `StringStaticFunctionNotSupported: static string function "${name}" is not supported`,
      HsDiagnosticCode.StringStaticFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  stringInstanceMethodNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `StringInstanceMethodNotSupported: string instance method "${name}" is not supported on Roku`,
      HsDiagnosticCode.StringInstanceMethodNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  arrayInstanceMethodNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ArrayInstanceMethodNotSupported: array instance method "${name}" is not supported on Roku`,
      HsDiagnosticCode.ArrayInstanceMethodNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  objectFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ObjectFunctionNotSupported: object function "${name}" is not supported`,
      HsDiagnosticCode.ObjectFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  ambiguousStringConversion(): HsDiagnostic {
    return createDiagnosticHelper(
      'AmbiguousStringConversion: String() cannot distinguish null from undefined after both become invalid in BrightScript. Convert them before storing or passing the value.',
      HsDiagnosticCode.AmbiguousStringConversion,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  objectIsUnsupported(reason: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ObjectIsUnsupported: Object.is() ${reason}`,
      HsDiagnosticCode.ObjectIsUnsupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  objectStaticFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ObjectStaticFunctionNotSupported: static object function "${name}" is not supported`,
      HsDiagnosticCode.ObjectStaticFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  dateFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `DateFunctionNotSupported: date function "${name}" is not supported`,
      HsDiagnosticCode.DateFunctionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  interfaceNotFound(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `InterfaceNotFound: interface "${name}" is not found in scope`,
      HsDiagnosticCode.InterfaceNotFound,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  isPrototypeOfExpectsExactlyOneArgument(numberArgsReceived: number): HsDiagnostic {
    return createDiagnosticHelper(
      `IsPrototypeOfExpectsExactlyOneArgument: isPrototypeOf expects exactly 1 argument, got ${numberArgsReceived}`,
      HsDiagnosticCode.IsPrototypeOfExpectsExactlyOneArgument,
      DiagnosticSeverity.Warning,
      createGenericLoc(),
    );
  },
  booleanArrayAssignedFromAnyArray(): HsDiagnostic {
    return createDiagnosticHelper(
      `BooleanArrayAssignedFromAnyArray: Boolean array assigned from non-boolean array. This is not supported in BrightScript. Please use a boolean array instead.`,
      HsDiagnosticCode.BooleanArrayAssignedFromAnyArray,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  tooManyNotsUnsupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `TooManyNotsUnsupported: More than 3 ! operators in a row. This is not supported in BrightScript. Please use a different approach.`,
      HsDiagnosticCode.TooManyNotsUnsupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },

  unaryOperatorOnInvalidType(operator: string): HsDiagnostic {
    return createDiagnosticHelper(
      operator === 'typeof'
        ? 'UnaryOperatorOnInvalidType: typeof cannot distinguish null from undefined after both become invalid in BrightScript. Preserve the distinction before passing or storing the value.'
        : `UnaryOperatorOnInvalidType: Unary operator '${operator}' applied to a non-numeric type. This will generate invalid BrightScript code. Consider using a numeric type or explicit type casting.`,
      HsDiagnosticCode.UnaryOperatorOnInvalidType,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  jsonImportsAreNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `JsonImportsAreNotSupported: Hosanna does not support importing json files as it can seriously impact performance. Instead, use code, such as 'const debugFlags = JSON.parse(ReadAsciiFile('pkg:/assets/meta/debug-flags.dev.json'));'`,
      HsDiagnosticCode.JsonImportsAreNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  inlineClassNotAllowed(): HsDiagnostic {
    return createDiagnosticHelper(
      `InlineClassNotAllowed: Inline classes are not allowed. Classes must be declared at the top level of the file.`,
      HsDiagnosticCode.InlineClassNotAllowed,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  duplicateClassName(className: string, otherClass: ClassDeclaration): HsDiagnostic {
    return createDiagnosticHelper(
      `DuplicateClassName: Duplicate class name "${className}" found. Class names must be unique across the whole project. This limitation will be lifted in a near release. We know it's a pain - sorry about that. For now, please rename one of these classes. The other class was in "${(otherClass.loc as any)?.filename}"`,
      HsDiagnosticCode.DuplicateClassName,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  numberStaticFunctionNotSupported(funcName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `NumberStaticFunctionNotSupported: static number function "${funcName}" is not supported`,
      HsDiagnosticCode.NumberStaticFunctionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc(),
    );
  },
  episilonKeywordNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'Number.EPSILON is emitted as the exact BrightScript Double 2^-52. Float calculations can round away this increment.',
      HsDiagnosticCode.EpisilonKeywordNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  numberIsNaNNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'NumberIsNaNNotSupported: Number.isNan is not supported, as NaN is not available on roku. isNaN global function can be used, with limited functionality',
      HsDiagnosticCode.NumberIsNaNNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  nanReturningFunctionDangerousOnRoku(functionName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `NanReturningFunctionDangerousOnRoku: "${functionName}" can return NaN, which is dangerous on Roku. ` +
        'Always validate the result using isNaN(value), or use truthy fallbacks like a || b or a ?? b. ' +
        'Examples: const n = parseInt(str); if (isNaN(n)) n = 0; or const n = parseFloat(str) ?? 0; or const s = (x).toFixed(2) || "0.00";',
      HsDiagnosticCode.NanReturningFunctionDangerousOnRoku,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  isNaNUnreliable(): HsDiagnostic {
    return createDiagnosticHelper(
      'IsNaNUnreliable: isNaN is not reliable in BrightScript. Use Number.isNaN instead.',
      HsDiagnosticCode.IsNaNUnreliable,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  binaryExpressionNotSupported(node: Node): HsDiagnostic {
    return createDiagnosticHelper(
      'BinaryExpressionNotSupported: This binary expression might not have correctly transpiled. Please double check the transpiler output, and rewrite this expression. Having any types in your code, or ambiguous types can cause these situations, so you may wish to add more type guidance here. The expression is: "' + (node as any).tsNode.getText() + '"',
      HsDiagnosticCode.BinaryExpressionNotSupported,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  possibleArrayMethodInvocationOnAmiguousType(methodName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `PossibleArrayMethodInvocationOnAmiguousType: The method "${methodName}" looks like an array method, but the receiver type is any, unknown, or otherwise ambiguous. Cast or narrow the receiver to an array before calling this method; dynamic runtime dispatch would be a slow unsafe path on Roku.`,
      HsDiagnosticCode.PossibleArrayMethodInvocationOnAmiguousType,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  stringMethodOnNonStringType(methodName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `StringMethodOnNonStringType: The method "${methodName}" is a string method, but the type of the object may not be a string. Cast to string (e.g. String(x) or \`\${x}\`) or add type information to avoid runtime errors.`,
      HsDiagnosticCode.StringMethodOnNonStringType,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  numberMethodOnNonNumberType(methodName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `NumberMethodOnNonNumberType: The method "${methodName}" is a number method, but the type of the object may not be a number. Cast to number (e.g. Number(x) or parseFloat(x)) or add type information to avoid runtime errors.`,
      HsDiagnosticCode.NumberMethodOnNonNumberType,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  unsupportedSpreadOperator(): HsDiagnostic {
    return createDiagnosticHelper(
      `UnsupportedSpreadOperator: Spread operator is not supported in this context. Please use a different approach.`,
      HsDiagnosticCode.UnsupportedSpreadOperator,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  argumentBindingIsNotSuported(): HsDiagnostic {
    return createDiagnosticHelper(
      `ArgumentBindingIsNotSuported: Argument binding is not supported in this context. Bind support is only for the context of a function call. Please use a different approach for passing default arguments, like using a default value in the function signature, or wrapping the function in another function that invokes it with the default value. e.g. function myFunc(a = 1) { return a; } or function myFunc() { return myFunc(1); }`,
      HsDiagnosticCode.ArgumentBindingIsNotSuported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  nonNullOperatorOnCallExpressionIsNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `NonNullOperatorOnCallExpressionIsNotSupported: Non-null operator on call expression is not supported. Please use a different approach for handling null values in this context. e.g. instead of instance.myFunction!(), use instance.myFunction?.()`,
      HsDiagnosticCode.NonNullOperatorOnCallExpressionIsNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  vagueStateFieldUsage(fieldName: string, interfaceName: string, vagueClassName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `VagueStateFieldUsage: Interface field "${fieldName}" on "${interfaceName}" has vague usage. This field is a state, observable, injectobservable, layoutstate, or lazy inject field, in at least one class "${vagueClassName}" accessed through an interface. Using safe access methods for better runtime safety. This can be less performant AND MAY CAUSE YOUR APP TO CRASH IF THIS IS FLAGGED INSIDE OF A SETTER OR GETTER. If you need to ensure better performance, please use or cast to the relevant concrete class instead of the interface.

      PLEASE TAKE SPECIAL CARE IF THIS WARNING OCCURS INSIDE A SETTER OR GETTER, AS IT MAY CAUSE YOUR APP TO CRASH DUE TO A CIRCULAR REFERENCE. If you are sure this field is present in the class, you can use the getField() method to access it safely, or cast to the concrete class.`,
      HsDiagnosticCode.VagueStateFieldUsage,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  vagueStructGetterAccess(fieldName: string, structClassName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `VagueStructGetterAccess: ViewStruct getter "${fieldName}" on "${structClassName}" accesses state. At runtime the field lives in struct.state. Using hs_safe_get for correct access. Be aware this is compiler magic - use struct.state.${fieldName} directly if you prefer explicit access.`,
      HsDiagnosticCode.VagueStructGetterAccess,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  unhandledBinaryExpression(operator: string, left: string, right: string): HsDiagnostic {
    return createDiagnosticHelper(
      `UnhandledBinaryExpression: Transpiler was unable to understand this binary expression with operator "${operator}" between "${left}" and "${right}". Please rewrite this expression, or add casting to help the transpiler understand it. If you think this is a bug, please report it to the Hosanna Roku team.`,
      HsDiagnosticCode.UnhandledBinaryExpression,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  numericLiteralExceedsMaxRokuSafeInt(value: number): HsDiagnostic {
    return createDiagnosticHelper(
      `NumericLiteralExceedsMaxRokuSafeInt: The numeric literal ${value} exceeds the maximum safe integer for Roku, which is 2147483647. This may cause unexpected behavior in your application. Please use a smaller value or handle this value differently.`,
      HsDiagnosticCode.NumericLiteralExceedsMaxRokuSafeInt,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  objectPrototypeMethodNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `ObjectPrototypeMethodNotSupported: Object.prototype functions and fields are not supported in BrightScript. hasOwnProperty() can crash on Roku associative arrays and arrays. Use Object.keys(obj).includes(key), an undefined check, or restructure the guard.`,
      HsDiagnosticCode.ObjectPrototypeMethodNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  bufferApiNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `BufferApiNotSupported: Node.js Buffer API is not supported. Please use HsCrypto instead (e.g. HsCrypto.base64Decode, HsCrypto.base64Encode, HsCrypto.sha256, etc.).`,
      HsDiagnosticCode.BufferApiNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  cryptoApiNotSupported(api?: string): HsDiagnostic {
    return createDiagnosticHelper(
      `CryptoApiNotSupported: Web/Node crypto${api ? ` (${api})` : ''} is not supported. Please use HsCrypto instead (e.g. HsCrypto.getRandomValues, HsCrypto.sha256).`,
      HsDiagnosticCode.CryptoApiNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },



  hosannaTranspilerVersionMismatch(expected: string, actual: string): HsDiagnostic {
    return createDiagnosticHelper(
      `HosannaTranspilerVersionMismatch: hosanna.json requires transpiler-version "${expected}", but current transpiler is "${actual}". Please update your project or use a matching transpiler version.`,
      HsDiagnosticCode.HosannaTranspilerVersionMismatch,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  hosannaTranspilerVersionMismatchNextWarning(expected: string, actual: string): HsDiagnostic {
    return createDiagnosticHelper(
      `HosannaTranspilerVersionMismatch: hosanna.json requires transpiler-version "${expected}", but current transpiler is "${actual}". ASSUMING USE OF LOCAL COMPILER FOR NEXT VERSION.`,
      HsDiagnosticCode.HosannaTranspilerVersionMismatch,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },
  unresolvedSideEffectImport(importPath: string): HsDiagnostic {
    return createDiagnosticHelper(
      `UnresolvedSideEffectImport: Cannot resolve side-effect import "${importPath}".`,
      HsDiagnosticCode.UnresolvedSideEffectImport,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  importRefersToExcludedFile(importPath: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ImportRefersToExcludedFile: Import "${importPath}" refers to a file excluded by hsconfig and will not be included in the build`,
      HsDiagnosticCode.ImportReferencesExcludedFile,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  onNotificationInvalidArgumentCount(): HsDiagnostic {
    return createDiagnosticHelper(
      `OnNotificationInvalidArgumentCount: The onNotification method expects exactly 1 arguments, which is the notfication, but received a different number. Please ensure you are passing the correct number of arguments.`,
      HsDiagnosticCode.OnNotificationInvalidArgumentCount,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  unsupportedArrayPatternElementInClosure(): HsDiagnostic {
    return createDiagnosticHelper(
      `UnsupportedArrayPatternElementInClosure: Nested ArrayPattern elements in closures are only supported with simple identifiers. Please rewrite this closure to use simple identifiers instead of array pattern elements.`,
      HsDiagnosticCode.UnsupportedArrayPatternElementInClosure,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  interfaceFieldNameIsNotAllowed(): HsDiagnostic {
    return createDiagnosticHelper(
      `InterfaceFieldNameIsNotAllowed: Interface values cannot be used to declare fields in interface declarations. Please use the actual enum value to declare the field. e.g. declare your interface as interface IExample{myField: string} instead of interface IExample{ [MyEnum.MyField]: string }`,
      HsDiagnosticCode.InterfaceFieldNameIsNotAllowed,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  vagueComputedAccess(vagueInstanceName: string, fieldName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `VagueComputedAccess: Accessing properties via computed keys (e.g. obj[dynamicKey]) for this instance could potentially lead to unsafe access of a getter, setter, or annotated field present in ${vagueInstanceName}. This computed access has been transpiled to be done safely, but might be slower. If you wish to optimize performance, please use direct property access instead, or use the getField() method if you know it is an observable field, or state field. e.g. obj.getField('${fieldName}')`,
      HsDiagnosticCode.VagueComputedAccess,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  dateNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `DateNotSupported: Js Date class is not supported in BrightScript. Please use the HsDate class instead.`,
      HsDiagnosticCode.DateNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  dateTypeNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `DateTypeNotSupported: Type 'Date' is not supported in BrightScript. Please use 'HsDate' instead.`,
      HsDiagnosticCode.DateTypeNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  dateStaticFunctionNotSupported(name: string): HsDiagnostic {
    return createDiagnosticHelper(
      `DateStaticFunctionNotSupported: 'Date.${name}' is not supported in BrightScript. Please use 'HsDate' instead.`,
      HsDiagnosticCode.DateStaticFunctionNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  dateConvertedToHsDate(usage: string): HsDiagnostic {
    return createDiagnosticHelper(
      `DateConvertedToHsDate: '${usage}' automatically converted to use HsDate via reflection.`,
      HsDiagnosticCode.DateConvertedToHsDate,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  promiseConvertedToHsPromise(usage: string): HsDiagnostic {
    return createDiagnosticHelper(
      `PromiseConvertedToHsPromise: '${usage}' automatically converted to use HsPromise via reflection.`,
      HsDiagnosticCode.PromiseConvertedToHsPromise,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  symbolBasicSupportOnRoku(): HsDiagnostic {
    return createDiagnosticHelper(
      'SymbolBasicSupportOnRoku: Symbol only has basic support on Roku; this will be interpreted as a string.',
      HsDiagnosticCode.SymbolBasicSupportOnRoku,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  weakMapConvertedToHsMap(usage: string): HsDiagnostic {
    return createDiagnosticHelper(
      `WeakMapConvertedToHsMap: '${usage}' automatically converted to Map semantics on Roku. Weak references and garbage-collection behavior are not preserved.`,
      HsDiagnosticCode.WeakMapConvertedToHsMap,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  nativeStaticFunctionReferenceNotSupported(usage: string): HsDiagnostic {
    return createDiagnosticHelper(
      `NativeStaticFunctionReferenceNotSupported: '${usage}' cannot be used as a function value. Wrap the call in a lambda instead, e.g. '() => ${usage}()'. Direct calls like '${usage}()' are supported.`,
      HsDiagnosticCode.NativeStaticFunctionReferenceNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  promiseStaticMethodNotSupported(methodName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `PromiseStaticMethodNotSupported: 'Promise.${methodName}' is not supported in HsPromise. Supported static methods: resolve, reject, all, race, allSettled, any.`,
      HsDiagnosticCode.PromiseStaticMethodNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  promiseNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      `PromiseNotSupported: Promise is not supported. Use HsPromise from @hs-src/hosanna-bridge-lib/Promises or ensure Promise usage is converted via the transpiler.`,
      HsDiagnosticCode.PromiseNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  findNodeMethodUsage(): HsDiagnostic {
    return createDiagnosticHelper(
      `FindNodeMethodUsage: Avoid using '.findNode()' directly. Instead, import and use 'findNode' from './utils' to avoid Roku SceneGraph bugs.`,
      HsDiagnosticCode.FindNodeMethodUsage,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  buildTimeoutExceeded(maxSeconds: number, actualSeconds: number): HsDiagnostic {
    return createDiagnosticHelper(
      `BuildTimeoutExceeded: build took ${actualSeconds.toFixed(1)}s which exceeds max of ${maxSeconds}s`,
      HsDiagnosticCode.BuildTimeoutExceeded,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  transpileError(description: string, loc: SourceLocation | ISourceLocation): HsDiagnostic {
    return createDiagnosticHelper(
      `TranspileError: ${description}`,
      HsDiagnosticCode.TranspileError,
      DiagnosticSeverity.TranspileError,
      loc,
      false
    );
  },

 enumMemberNotFound(enumName: string, key: string): HsDiagnostic {
   return createDiagnosticHelper(
     `EnumMemberNotFound: Enum member "${key}" not found in enum "${enumName}"`,
     HsDiagnosticCode.EnumMemberNotFound,
     DiagnosticSeverity.Error,
     createGenericLoc()
   );
 },

 unsupportedRegexFlag(flag: string): HsDiagnostic {
   return createDiagnosticHelper(
     `UnsupportedRegexFlag: The regex flag "${flag}" is not supported by BrightScript's roRegex. Flags "u" (unicode) and "y" (sticky) are not supported and will be ignored at runtime.`,
     HsDiagnosticCode.UnsupportedRegexFlag,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

 jsonStringifyReplacerNotSupported(): HsDiagnostic {
   return createDiagnosticHelper(
     'JsonStringifyReplacerNotSupported: The "replacer" parameter of JSON.stringify is not supported on Roku devices. This option will be ignored at runtime.',
     HsDiagnosticCode.JsonStringifyReplacerNotSupported,
     DiagnosticSeverity.Error,
     createGenericLoc()
   );
 },

 jsonStringifySpaceNotSupported(): HsDiagnostic {
   return createDiagnosticHelper(
     'JsonStringifySpaceNotSupported: The "space" parameter of JSON.stringify (for pretty-printing) is not supported on Roku devices. This option will be ignored at runtime.',
     HsDiagnosticCode.JsonStringifySpaceNotSupported,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

 typeofOnBrsNodeMethodCausesCrash(): HsDiagnostic {
   return createDiagnosticHelper(
     'TypeofOnBrsNodeMethodCausesCrash: typeof on a method of ISGROSGNode or IBrsNode can crash at runtime on Roku. Use a different check or store the method reference safely.',
     HsDiagnosticCode.TypeofOnBrsNodeMethodCausesCrash,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

  comparisonOfBrsNodeMethodCausesCrash(): HsDiagnostic {
   return createDiagnosticHelper(
     'ComparisonOfBrsNodeMethodCausesCrash: Comparing a method of ISGROSGNode or IBrsNode can crash at runtime on Roku. Use a different comparison strategy.',
     HsDiagnosticCode.ComparisonOfBrsNodeMethodCausesCrash,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

  typeofRokuGlobalFunction(functionName: string): HsDiagnostic {
   return createDiagnosticHelper(
     `TypeofRokuGlobalFunction: Do not guard Roku global function "${functionName}" with typeof. These globals are always available on Roku; call the global directly or isolate non-Roku behavior behind platform-specific code.`,
     HsDiagnosticCode.TypeofRokuGlobalFunction,
     DiagnosticSeverity.Error,
     createGenericLoc()
   );
 },

  statementVoidExpressionErased(): HsDiagnostic {
    return createDiagnosticHelper(
      'StatementVoidExpressionErased: Statement-position `void` is erased for BrightScript output; side-effecting operands are still emitted and evaluated.',
      HsDiagnosticCode.StatementVoidExpressionErased,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  satisfiesExpressionErased(): HsDiagnostic {
    return createDiagnosticHelper(
      'SatisfiesExpressionErased: TypeScript `satisfies` is erased for BrightScript output. The runtime expression is emitted unchanged, but the type constraint is compile-time only.',
      HsDiagnosticCode.SatisfiesExpressionErased,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  assignmentExpressionValueNotSupported(): HsDiagnostic {
    return createDiagnosticHelper(
      'AssignmentExpressionValueNotSupported: Using the value of an assignment expression (e.g. `y = (x = value)`, `foo(x = value)`, `return x = value`) is not supported. BrightScript assignments are statements, so the emitted `=` would be parsed as a comparison and produce a boolean instead of assigning. Split the assignment into its own statement.',
      HsDiagnosticCode.AssignmentExpressionValueNotSupported,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  ternaryIifeSlowPath(): HsDiagnostic {
   return createDiagnosticHelper(
     'TernaryIifeSlowPath: Ternary uses IIFE (slow path) for correct short-circuit semantics. Consider refactoring to avoid referencing the test variable in branches, or use assignment context for faster if/else emission.',
     HsDiagnosticCode.TernaryIifeSlowPath,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

  nullishCoalescingIifeSlowPath(): HsDiagnostic {
   return createDiagnosticHelper(
     'NullishCoalescingIifeSlowPath: Nullish coalescing (??) uses IIFE (slow path) for correct short-circuit semantics. Consider refactoring to avoid function calls or right-side references to left in the expression, or use assignment context for faster if/else emission.',
     HsDiagnosticCode.NullishCoalescingIifeSlowPath,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

  sgnodeEqualityUsesHsEqual(): HsDiagnostic {
   return createDiagnosticHelper(
     'SgnodeEqualityUsesHsEqual: SGNode equality (===) is not safe on Roku. The transpiler uses hs_equal for safe instance comparison.',
     HsDiagnosticCode.SgnodeEqualityUsesHsEqual,
     DiagnosticSeverity.Warning,
     createGenericLoc()
   );
 },

  anyEqualityUsesHsEqual(): HsDiagnostic {
    return createDiagnosticHelper(
      'AnyEqualityUsesHsEqual: Strict equality (`===` / `!==`) involves at least one `any`- or `unknown`-typed operand. BrightScript reference equality is unsafe here; the transpiler uses hs_equal for JS-like comparison. Remove unnecessary casts or compare a stable primitive field (e.g. `_hid`) for faster, clearer code.',
      HsDiagnosticCode.AnyEqualityUsesHsEqual,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  unsignedRightShiftPolyfill(): HsDiagnostic {
    return createDiagnosticHelper(
      'UnsignedRightShiftPolyfill: The `>>>` / `>>>=` operator is not native BrightScript; it is lowered to hs_unsigned_right_shift (ES `ToUint32` on both operands, zero-fill shift). Prefer being explicit if you need a different behavior, or suppress with // hs:disable-next-line HS-1119.',
      HsDiagnosticCode.UnsignedRightShiftPolyfill,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  bitwiseOperatorPolyfill(operator: string): HsDiagnostic {
    return createDiagnosticHelper(
      `BitwiseOperatorPolyfill: The \`${operator}\` operator is lowered through Hosanna bitwise helpers on Roku to preserve JavaScript ToInt32 behavior. This is slower than native BrightScript operators; avoid it in hot paths or suppress with // hs:disable-next-line HS-1126.`,
      HsDiagnosticCode.BitwiseOperatorPolyfill,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  logicalCompoundAssignmentLowered(operator: string): HsDiagnostic {
    return createDiagnosticHelper(
      `LogicalCompoundAssignmentLowered: The \`${operator}\` operator is lowered to an if-statement on Roku. Short-circuiting is preserved, but complex assignment targets can be evaluated again when the write occurs; avoid side-effectful targets or suppress with // hs:disable-next-line HS-1127.`,
      HsDiagnosticCode.LogicalCompoundAssignmentLowered,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  nativeFunctionClosureOrVariadicInvocation(functionName: string): HsDiagnostic {
    return createDiagnosticHelper(
      `NativeFunctionClosureOrVariadicInvocation: Native Roku function "${functionName}" is invoked through a closure or variadic path. Native functions expect direct argument passing; this may cause incorrect behavior at runtime. Call the function directly instead.`,
      HsDiagnosticCode.NativeFunctionClosureOrVariadicInvocation,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  rokuCallFuncTooManyArguments(maxTotalArguments: number): HsDiagnostic {
    return createDiagnosticHelper(
      `RokuCallFuncTooManyArguments: CallFunc supports at most ${maxTotalArguments} total arguments (function name plus pass-through args) on BrightScript; this call exceeds that limit and may fail at runtime.`,
      HsDiagnosticCode.RokuCallFuncTooManyArguments,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  memberAssignmentOnCallableReference(): HsDiagnostic {
    return createDiagnosticHelper(
      'MemberAssignmentOnCallableReference: BrightScript represents function and constructor references as plain function pointers; you cannot attach arbitrary properties to them (unlike JavaScript). Store side data in a separate map, on an object wrapper, or on module scope instead.',
      HsDiagnosticCode.MemberAssignmentOnCallableReference,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  reuseClosuresRequiresRelease(className: string, methodName?: string): HsDiagnostic {
    const target = methodName ? `${className}.${methodName}` : className;
    return createDiagnosticHelper(
      `ReuseClosuresRequiresRelease: @reuseClosures on "${target}" requires deterministic synchronous release teardown (a release(), onWillRelease(), destroy(), or dispose() method on the class or an ancestor). Skipping closure slot/arena reuse and falling back to standard closure allocation.`,
      HsDiagnosticCode.ReuseClosuresRequiresRelease,
      DiagnosticSeverity.Warning,
      createGenericLoc()
    );
  },

  reuseClosuresInvalidMethod(className: string, methodName: string, reason: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ReuseClosuresInvalidMethod: @reuseClosures cannot be applied to "${className}.${methodName}" because ${reason}.`,
      HsDiagnosticCode.ReuseClosuresInvalidMethod,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },
  incompatibleOverrideRest(base: string, derived: string, method: string, baseCount: number, baseRest: number, ownCount: number, ownRest: number): HsDiagnostic {
    const arity = (count: number, rest: number) => rest < 0 ? `${count} positional` : `${rest} positional + packed rest`;
    return createDiagnosticHelper(
      `IncompatibleOverrideRest: ${derived}.${method} (${arity(ownCount, ownRest)}) cannot receive calls to ${base}.${method} (${arity(baseCount, baseRest)}). Match the base rest position or omit the entire rest tail.`,
      HsDiagnosticCode.IncompatibleOverrideRest,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  objectFromEntriesUnsupportedShape(reason: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ObjectFromEntriesUnsupportedShape: Object.fromEntries() ${reason}. Pass an array or Map of [key, value] pairs with non-symbol keys.`,
      HsDiagnosticCode.ObjectFromEntriesUnsupportedShape,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

  explicitInputOmittedByTsConfig(filePath: string, hsConfigPath: string, tsConfigPath: string): HsDiagnostic {
    return createDiagnosticHelper(
      `ExplicitInputOmittedByTsConfig: "${filePath}" is listed explicitly in ${hsConfigPath} "files", ` +
      `but is omitted from the TypeScript program configured by ${tsConfigPath} (check "include", "exclude", or "files").`,
      HsDiagnosticCode.ExplicitInputOmittedByTsConfig,
      DiagnosticSeverity.Error,
      createGenericLoc()
    );
  },

}

export interface DiagnosticInfo {
  message: string;
  code: number;
  severity: DiagnosticSeverity;
}

function createGenericLoc(): SourceLocation | ISourceLocation {
  return {
    start: {
      line: 0,
      column: 0,
      index: 0,
    },
    end: {
      line: 0,
      column: 0,
      index: 0
    },
    filename: '',
    identifierName: null,
  };
}

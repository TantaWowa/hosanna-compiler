import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * This covers static string Json expressions
 */
describe('SG Node Call expressions', async () => {
  describe('observe', async () => {


    it('wires up core helper with callback function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.__hs_nodeFieldObservers = {} as Record<string, Function>;

              const v = new View();

              hs_native_log('m.__hs_nodeFieldObservers');
              hs_native_roku('click = m.__hs_nodeFieldObservers[m.__hs_nodeFieldObservers.keys()[0]]');
              let info;

              hs_native_roku('info = click[click.keys()[0]]');
              console.info(info);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(info.field, 'click'),
                // hs:disable-next-line HS-1163
                ht_testResult(info.callback !== undefined, true),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(info.node._oid, v.node._oid),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          ` import { Node } from './Node';
            export class View {
              node: Node;
              constructor() {
                this.node = new Node();
                this.node.observeField("click", (event: any) => console.info('got event', event));
              }

              onNodeClick(event: any) {
              }
            }
      `),
        getNodeFile(),
      ]);
    });
    it('wires up core helper with callback class callback', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.__hs_nodeFieldObservers = {} as Record<string, Function>;

              const v = new View();

              hs_native_log('m.__hs_nodeFieldObservers');
              hs_native_roku('click = m.__hs_nodeFieldObservers[m.__hs_nodeFieldObservers.keys()[0]]');
              let info;

              hs_native_roku('info = click[click.keys()[0]]');
              console.info(info);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(info.field, 'click'),
                // hs:disable-next-line HS-1163
                ht_testResult(info.callback !== undefined, true),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(info.node._oid, v.node._oid),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          ` import { Node } from './Node';
            export class View {
              node: Node;
              constructor() {
                this.node = new Node();
                this.node.observeField("click", this.onNodeClick);
              }

              onNodeClick(event: any) {
              }
            }
      `),
        getNodeFile(),
      ]);
    });
    it('wires up core helper with bound class callback', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.__hs_nodeFieldObservers = {} as Record<string, Function>;

              const v = new View();

              hs_native_log('m.__hs_nodeFieldObservers');
              hs_native_roku('click = m.__hs_nodeFieldObservers[m.__hs_nodeFieldObservers.keys()[0]]');
              let info;

              hs_native_roku('info = click[click.keys()[0]]');
              console.info(info);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(info.field, 'click'),
                // hs:disable-next-line HS-1163
                ht_testResult(info.callback !== undefined, true),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(info.node._oid, v.node._oid),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          ` import { Node } from './Node';
            export class View {
              node: Node;
              constructor() {
                this.node = new Node();
                this.node.observeField("click", this.onNodeClick.bind(this));
              }

              onNodeClick(event: any) {
              }
            }
      `),
        getNodeFile(),
      ]);
    });

    //END observe
  });


  describe('unobserve', async () => {


    it('unobserve one callback function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.__hs_nodeFieldObservers = {} as Record<string, Function>;

              const v = new View();

              hs_native_log('m.__hs_nodeFieldObservers');
              ht_return([
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(Object.keys(this.__hs_nodeFieldObservers).length, 0),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          ` import { Node } from './Node';
            export class View {
              node: Node;
              constructor() {
                this.node = new Node();
                const handler = (event: any) => console.info('got event', event);
                this.node.observeField("click", handler);
                this.node.unobserveField("click", handler);
              }

              onNodeClick(event: any) {
              }
            }
      `),
        getNodeFile(),
      ]);
    });
    it('unobserves all callbacks for field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.__hs_nodeFieldObservers = {} as Record<string, Function>;

              const v = new View();

              hs_native_log('m.__hs_nodeFieldObservers');
              ht_return([
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(Object.keys(this.__hs_nodeFieldObservers).length, 0),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          ` import { Node } from './Node';
            export class View {
              node: Node;
              constructor() {
                this.node = new Node();
                const handler = (event: any) => console.info('got event', event)
                this.node.observeFieldScoped("click", handler);
                this.node.unobserveFieldScoped('click', handler);
              }

              onNodeClick(event: any) {
              }
            }
      `),
        getNodeFile(),
      ]);
    });


    //END unobserve
  });

  describe('message port cleanup', () => {
    for (const existingNodeId of [false, true]) {
      it(`removes a native port observer ${existingNodeId ? 'with an id from another component' : 'without a marshalled callback id'}`, async () => {
        await transpileAndRunBrs([
          getPortObserverApiFile(),
          new HsTestFile('source/main.ts', `
            // hs:no-module
            import { ISGISGNodeField } from './PortObserverApi';
            function _main() {
              let node: ISGISGNodeField;
              let port: any;
              ${nativeObserverProbe}
              ${existingNodeId ? "hs_native_roku('node.__oid = \"other-component-node\"');" : ''}
              node.observeFieldScoped('state', port);
              node.unobserveFieldScoped('state');
              ht_return([
                ht_testResult(node.enhancedScopedObservations, 1, 'port uses component-aware native registration'),
                ht_testResult(node.scopedObservations, 0, 'modern firmware avoids the deprecated port overload'),
                ht_testResult(node.unscopedObservations, 0, 'port does not use unscoped registration'),
                ht_testResult(node.scopedRemovals, 1, 'cleanup reaches native API'),
                ht_testResult(node.unscopedRemovals, 0, 'cleanup preserves other components'),
                ht_testResult(node.lastField, 'state'),
                ht_testResult(node.lastPortType, 'roMessagePort'),
              ]);
            }
          `),
        ]);
      });
    }

    it('cleans a mixed callback and native port field without clearing other fields', async () => {
      await transpileAndRunBrs([
        getPortObserverApiFile(),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISGISGNodeField } from './PortObserverApi';
          function _main() {
            let node: ISGISGNodeField;
            let port: any;
            let observerCount: number;
            ${nativeObserverProbe}
            node.observeFieldScoped('state', () => {});
            node.observeFieldScoped('position', () => {});
            node.observeFieldScoped('state', port);
            node.unobserveFieldScoped('state');
            hs_native_roku('observerCount = m.__hs_nodeFieldObservers.count()');
            ht_return([
              ht_testResult(node.scopedObservations, 2, 'callbacks keep the original scoped API'),
              ht_testResult(node.enhancedScopedObservations, 1, 'port uses the enhanced scoped API'),
              ht_testResult(node.scopedRemovals, 1),
              ht_testResult(node.unscopedRemovals, 0),
              ht_testResult(observerCount, 1, 'unrelated position callback remains registered'),
            ]);
          }
        `),
      ]);
    });

    it('does not remove a native port when an unknown callback is unobserved', async () => {
      await transpileAndRunBrs([
        getPortObserverApiFile(),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISGISGNodeField } from './PortObserverApi';
          function _main() {
            let node: ISGISGNodeField;
            let port: any;
            ${nativeObserverProbe}
            node.observeFieldScoped('state', port);
            node.unobserveFieldScoped('state', () => {});
            ht_return([
              ht_testResult(node.enhancedScopedObservations, 1),
              ht_testResult(node.scopedRemovals, 0, 'callback-specific cleanup leaves port connected'),
              ht_testResult(node.unscopedRemovals, 0),
            ]);
          }
        `),
      ]);
    });

    it('keeps scoped registration and cleanup when the enhanced native API is unavailable', async () => {
      await transpileAndRunBrs([
        getPortObserverApiFile(),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISGISGNodeField } from './PortObserverApi';
          function _main() {
            let node: ISGISGNodeField;
            let port: any;
            ${nativeObserverProbe}
            hs_native_roku(\`
              node.delete("observeFieldScopedEx")
            \`);
            node.observeFieldScoped('state', port);
            node.unobserveFieldScoped('state');
            ht_return([
              ht_testResult(node.scopedObservations, 1),
              ht_testResult(node.enhancedScopedObservations, 0),
              ht_testResult(node.scopedRemovals, 1),
              ht_testResult(node.unscopedObservations, 0),
              ht_testResult(node.unscopedRemovals, 0),
            ]);
          }
        `),
      ]);
    });
  });


  describe('scoped port and callback ownership', () => {
    for (const capableFirst of [false, true]) {
      it(`detects Ex support for each receiver (${capableFirst ? 'capable first' : 'legacy first'})`, async () => {
        await transpileAndRunBrs([
          getPortObserverApiFile(),
          new HsTestFile('source/main.ts', `
            // hs:no-module
            import { ISGISGNodeField } from './PortObserverApi';
            function _main() {
              let node: ISGISGNodeField;
              let port: any;
              ${nativeObserverProbe}
              const firstNode = node;
              ${nativeObserverProbe}
              const secondNode = node;
              hs_native_roku('${capableFirst ? 'secondNode' : 'firstNode'}.delete("observeFieldScopedEx")');
              const firstRegistered = firstNode.observeFieldScopedEx('state', port);
              const secondRegistered = secondNode.observeFieldScopedEx('state', port);
              const legacyNode = ${capableFirst ? 'secondNode' : 'firstNode'};
              legacyNode.observeFieldScoped('state', port);
              ht_return([
                ht_testResult(firstRegistered, ${capableFirst}),
                ht_testResult(secondRegistered, ${!capableFirst}),
                ht_testResult(firstNode.enhancedScopedObservations, ${capableFirst ? 1 : 0}),
                ht_testResult(secondNode.enhancedScopedObservations, ${capableFirst ? 0 : 1}),
                ht_testResult(legacyNode.scopedObservations, 1, 'legacy receiver keeps its own fallback'),
              ]);
            }
          `),
        ]);
      });
    }

    for (const portFirst of [false, true]) {
      it(`keeps the port when the last callback is removed (${portFirst ? 'port first' : 'callback first'})`, async () => {
        await transpileAndRunBrs([
          getPortObserverApiFile(),
          new HsTestFile('source/main.ts', `
            // hs:no-module
            import { ISGISGNodeField } from './PortObserverApi';
            function _main() {
              let node: ISGISGNodeField;
              let port: any;
              let callbacksAfterRemoval: number;
              let callbacksAfterCleanup: number;
              let portsAfterCleanup: number;
              ${nativeObserverProbe}
              const callback = () => {};
              ${portFirst ? "node.observeFieldScopedEx('state', port);" : ''}
              node.observeFieldScoped('state', callback);
              ${portFirst ? '' : "node.observeFieldScopedEx('state', port);"}
              node.unobserveFieldScoped('state', callback);
              hs_native_roku(\`
                callbacksAfterRemoval = -1
                callbackBucket = m.__hs_nodeFieldObservers[node.__oid + "__state"]
                if callbackBucket <> invalid then callbacksAfterRemoval = callbackBucket.count()
              \`);
              const removalsBeforeCleanup = node.scopedRemovals;
              node.observeFieldScoped('state', callback);
              node.unobserveFieldScoped('state', callback);
              const removalsAfterReAdd = node.scopedRemovals;
              node.unobserveFieldScoped('state');
              hs_native_roku('callbacksAfterCleanup = m.__hs_nodeFieldObservers.count()');
              hs_native_roku('portsAfterCleanup = m.__hs_nodeFieldPortObservers.count()');
              ht_return([
                ht_testResult(callbacksAfterRemoval, 0, 'removed callback is no longer dispatched'),
                ht_testResult(removalsBeforeCleanup, 0, 'known callback cleanup preserves the owned port'),
                ht_testResult(removalsAfterReAdd, 0, 're-added callback cleanup still preserves the port'),
                ht_testResult(node.scopedObservations, 1, 'empty bucket retains the single native dispatcher'),
                ht_testResult(node.enhancedScopedObservations, 1),
                ht_testResult(node.scopedRemovals, 1, 'field-wide cleanup disconnects once'),
                ht_testResult(callbacksAfterCleanup, 0),
                ht_testResult(portsAfterCleanup, 0),
              ]);
            }
          `),
        ]);
      });
    }

    it('still disconnects the native dispatcher after the last callback without a port', async () => {
      await transpileAndRunBrs([
        getPortObserverApiFile(),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISGISGNodeField } from './PortObserverApi';
          function _main() {
            let node: ISGISGNodeField;
            let port: any;
            let remainingCallbacks: number;
            ${nativeObserverProbe}
            const callback = () => {};
            node.observeFieldScoped('state', callback);
            node.unobserveFieldScoped('state', callback);
            hs_native_roku('remainingCallbacks = m.__hs_nodeFieldObservers.count()');
            ht_return([
              ht_testResult(node.scopedRemovals, 1),
              ht_testResult(remainingCallbacks, 0),
            ]);
          }
        `),
      ]);
    });

    it('returns native Ex registration success and forwards info fields', async () => {
      await transpileAndRunBrs([
        getPortObserverApiFile(),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISGISGNodeField } from './PortObserverApi';
          function _main() {
            let node: ISGISGNodeField;
            let port: any;
            ${nativeObserverProbe}
            const registered = node.observeFieldScopedEx('state', port, ['position']);
            node.unobserveFieldScoped('state');
            ht_return([
              ht_testResult(registered, true),
              ht_testResult(node.lastInfoFields.length, 1),
              ht_testResult(node.lastInfoFields[0], 'position'),
              ht_testResult(node.enhancedScopedObservations, 1),
              ht_testResult(node.scopedObservations, 0),
              ht_testResult(node.scopedRemovals, 1),
            ]);
          }
        `),
      ]);
    });

    for (const available of [false, true]) {
      it(`does not retain a port marker when Ex ${available ? 'registration fails' : 'is unavailable'}`, async () => {
        await transpileAndRunBrs([
          getPortObserverApiFile(),
          new HsTestFile('source/main.ts', `
            // hs:no-module
            import { ISGISGNodeField } from './PortObserverApi';
            function _main() {
              let node: ISGISGNodeField;
              let port: any;
              let remainingPorts: number;
              ${nativeObserverProbe}
              ${available ? '' : 'hs_native_roku(\'node.delete("observeFieldScopedEx")\');'}
              node.portRegistrationSucceeds = false;
              const registered = node.observeFieldScopedEx('state', port);
              const callback = () => {};
              node.observeFieldScoped('state', callback);
              node.unobserveFieldScoped('state', callback);
              hs_native_roku('remainingPorts = m.__hs_nodeFieldPortObservers.count()');
              ht_return([
                ht_testResult(registered, false),
                ht_testResult(node.enhancedScopedObservations, ${available ? 1 : 0}),
                ht_testResult(node.scopedObservations, 1, 'no degraded port registration'),
                ht_testResult(node.scopedRemovals, 1, 'failed port does not prevent callback cleanup'),
                ht_testResult(remainingPorts, 0),
              ]);
            }
          `),
        ]);
      });
    }
  });

  //Throws an error if the target is not an instance of a class
});

describe('FindNode MethodUsage warning', async () => {
  it('warns when .findNode() is used directly', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Node } from './Node';
        function _main() {
          const n = new Node();
          const child = n.findNode("some-id");
          ht_return([
            ht_testResult(true, true, "executed with findNode"),
          ]);
        }
      `),
      new HsTestFile('source/Node.ts', `
        export class Node {
          findNode(id: string): any {
            return {};
          }
        }
      `)
    ], /FindNodeMethodUsage: Avoid using '.findNode\(\)' directly/);
  });
});

describe('SceneGraph node hasOwnProperty diagnostics', async () => {
  it('errors when hasOwnProperty is called on a SceneGraph node type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface ISGROSGNode {
          id: string;
        }

        function _main() {
          const node = {} as ISGROSGNode;
          const hasId = node.hasOwnProperty('id');
          ht_return([
            ht_testResult(hasId, true),
          ]);
        }
      `)
    ], /ObjectPrototypeMethodNotSupported/);
  });
});

function getNodeFile(): HsTestFile {

  return new HsTestFile('source/Node.ts',
    `
    export interface ISGISGNodeField{
      observeField(fieldName: string, callback: Function): void;
      observeFieldScoped(fieldName: string, callback: Function): void;
      unobserveField(fieldName: string, callback?: Function): void;
      unobserveFieldScoped(fieldName: string, callback?: Function): void;
      findNode(id: string): any;
    }


    export class Node implements ISGISGNodeField {
      click: boolean;

      addFields(fields: Record<string, any>){
        for(const key in fields){
          this[key] = fields[key];
        }
      }
      observeField(fieldName: string, callback: Function){
      }
      observeFieldScoped(fieldName: string, callback: Function){
      }
      unobserveFieldScoped(fieldName: string, callback?: Function){
      }
      unobserveField(fieldName: string, callback?: Function){
      }

     findNode(id: string): any {
        return { id }; // stub return for runtime test
      }
    }
    `);

}

// Execute the actual runtime helper with a real roMessagePort. The SG API probe
// records native calls because the in-process runner does not model SG components.
const nativeObserverProbe = `hs_native_roku(\`
  m.__hs_nodeFieldObservers = {}
  m.__hs_nodeFieldPortObservers = {}
  port = CreateObject("roMessagePort")
  node = {
    scopedObservations: 0
    enhancedScopedObservations: 0
    unscopedObservations: 0
    scopedRemovals: 0
    unscopedRemovals: 0
    lastField: ""
    lastPortType: ""
    lastInfoFields: []
    portRegistrationSucceeds: true
    addFields: function(fields)
      m.append(fields)
    end function
    observeField: function(field, observer)
      m.unscopedObservations++
    end function
    observeFieldScoped: function(field, observer)
      m.scopedObservations++
      m.lastField = field
      m.lastPortType = type(observer)
      if type(observer) = "roMessagePort" then return m.portRegistrationSucceeds
      return true
    end function
    observeFieldScopedEx: function(field, observer, infoFields = invalid)
      m.enhancedScopedObservations++
      m.lastField = field
      m.lastPortType = type(observer)
      m.lastInfoFields = infoFields
      return m.portRegistrationSucceeds
    end function
    unobserveField: function(field)
      m.unscopedRemovals++
    end function
    unobserveFieldScoped: function(field)
      m.scopedRemovals++
      m.lastField = field
    end function
  }
\`);`;

function getPortObserverApiFile(): HsTestFile {
  return new HsTestFile('source/PortObserverApi.ts', `
    export interface ISGISGNodeField {
      scopedObservations: number;
      enhancedScopedObservations: number;
      unscopedObservations: number;
      scopedRemovals: number;
      unscopedRemovals: number;
      lastField: string;
      lastPortType: string;
      lastInfoFields: string[];
      portRegistrationSucceeds: boolean;
      observeFieldScoped(field: string, observer: any): void;
      observeFieldScopedEx(field: string, port: any, infoFields?: string[]): boolean;
      unobserveFieldScoped(field: string, callback?: Function): void;
    }
  `);
}

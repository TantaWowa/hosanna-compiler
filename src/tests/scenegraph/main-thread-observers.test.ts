import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Main-thread SceneGraph observer transport', () => {
  it.each([false, true])('dispatches and removes callbacks with port mode=%s', async mainThread => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          hs_native_roku(\`
            m.__hs_main_thread_port = invalid
            if ${mainThread ? 'true' : 'false'} then m.__hs_main_thread_port = CreateObject("roMessagePort")
            node = {
              __oid: "probe",
              portObservations: 0,
              scopedObservations: 0,
              portRemovals: 0,
              scopedRemovals: 0,
              observeField: function(field, port)
                m.portObservations++
              end function,
              observeFieldScoped: function(field, name)
                m.scopedObservations++
              end function,
              unobserveField: function(field)
                m.portRemovals++
              end function,
              unobserveFieldScoped: function(field)
                m.scopedRemovals++
              end function
            }
            callback = {
              _hid: "callback",
              calls: 0,
              call: function(scope, args)
                m.calls++
                m.value = args[0].getData()
              end function
            }
            hs_core_sgnode_observeField(node, "state", callback)
            event = {
              node: node,
              getRoSGNode: function()
                return m.node
              end function,
              getField: function()
                return "state"
              end function,
              getData: function()
                return "ready"
              end function
            }
            hs_core_observer_observeFieldCallback(event)
            hs_core_sgnode_unobserveField(node, "state")
            ht_return([
              ht_testResult(node.portObservations, ${mainThread ? 1 : 0}, "port registration"),
              ht_testResult(node.scopedObservations, ${mainThread ? 0 : 1}, "component registration"),
              ht_testResult(callback.calls, 1, "callback dispatched once"),
              ht_testResult(callback.value, "ready", "event payload retained"),
              ht_testResult(node.portRemovals, ${mainThread ? 1 : 0}, "port cleanup"),
              ht_testResult(node.scopedRemovals, ${mainThread ? 0 : 1}, "component cleanup"),
              ht_testResult(m.__hs_nodeFieldObservers.count(), 0, "registry released")
            ])
          \`);
        }
      `),
    ]);
  });
});

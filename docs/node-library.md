# Roku Node Library Generation

Hosanna node libraries expose Roku SceneGraph components from TypeScript classes. The class decorator names the generated component; the `HsSGNode<TTop>` top interface defines the generated XML fields and `callFunc` functions.

## Authoring Contract

Use `@node` or `@taskNode` on a class that extends `HsSGNode<TTop>`. `TTop` must be an interface that extends the project SG node interface and declares only the generated node surface:

```ts
interface ISGNode {
  id: string;
  observeField(fieldName: string, callback: Function): void;
  callFunc(functionName: string, args?: unknown): unknown;
}

interface IAnalyticsNode extends ISGNode {
  writeKey: string;
  lastEvent: Record<string, unknown>;
  track(name: string, properties?: Record<string, unknown>): void;
}

@node("VendorAnalytics", "Group")
export class VendorAnalytics extends HsSGNode<IAnalyticsNode> {
  start() {
    this.top.observeField("writeKey", (event) => this.onWriteKeyChanged(event));
  }

  private onWriteKeyChanged(_event: unknown) {}

  track(name: string, properties: Record<string, unknown> = {}) {
    this.top.lastEvent = { name, properties, writeKey: this.top.writeKey };
  }
}
```

The generated XML includes fields for top-interface data properties and functions for top-interface method signatures. The generated BrightScript wrapper creates the authored class instance in `init`, assigns `instance.top = m.top`, calls `start()` when present, and exposes public component-scope functions that delegate to the instance.

## Fields

Generated fields come from properties declared directly on the top interface, plus supported non-SG base interfaces. Built-in SG members inherited from `ISGNode` are not emitted.

Supported TypeScript-to-XML field mappings are intentionally narrow:

- `string` -> `string`
- `boolean` -> `boolean`
- `number` -> `float`
- `Record<...>` or object type literals -> `assocarray`
- arrays and tuples -> `array`
- `any`, `unknown`, and `object` -> `object`
- type names ending in `Node` -> `node`

Unsupported property types emit `HS-1134`.

## Functions

Generated node functions come from method signatures or function-typed properties on the top interface:

```ts
interface IPlayerCardNode extends ISGNode {
  title: string;
  refresh(force?: boolean): void;
}
```

The class must implement each generated function as a public instance method. Private or static implementations emit `HS-1134`.

These functions are Roku `callFunc` functions, not real methods on the node dictionary. The wrapper must generate public, un-namespaced BrightScript functions such as `function refresh(force = invalid)`, because SceneGraph resolves component functions by name. Generated internal state uses `__hs_nodeLibrary_*` names to avoid collisions.

## Observation

Author code should use Hosanna function-pointer callbacks for field observation:

```ts
this.top.observeField("writeKey", (event) => this.onWriteKeyChanged(event));
```

Do not use native Roku string callback names in authored TypeScript classes:

```ts
this.top.observeField("writeKey", "onWriteKeyChanged");
```

That string form requires an un-namespaced component-scope BrightScript function. It is only appropriate in generated wrapper code when the generator owns that function.

## Deprecated MVP Prototype Decorators

The interface-driven model does not use member decorators for node-library exposure. Do not use `@field`, `@nodeFunction`, `@sgTop`, or `@sgContextNode`; those emit `HS-1134`.

## Task Nodes

`@taskNode` currently targets Roku `Task` components only. The top interface should declare task fields such as `args` and `output`. The authored class must implement public instance `run()`, and should read task inputs from `this.top.args`. The generated wrapper builds the authored class in `init`, assigns `m.instance.top = m.top`, sets `m.top.functionName = "run"`, calls `m.instance.run()`, and writes the return value to `m.top.output` when that field exists.

## Generated Files

Each node emits a colocated XML/BRS pair:

- `components/hosanna/generated/<NodeName>.xml`
- `components/hosanna/generated/<NodeName>.brs`

The XML uses the normal Hosanna script-import placeholder path, so it imports the generated wrapper BRS and the active source output, including `source_0.brs` bundle files when bundling is enabled.

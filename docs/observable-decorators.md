# Observable decorators on models and view models

`@observableField` and `@observable([...])` work on any class that extends
`HsObservable`, not only on views. This is what lets a screen keep its
behaviour in a view model, and lets one model observe another.

The compiler emits calls on the instance. The base class supplies the methods:
`getField`, `setField`, `setObservableStateField`, `registerObservableField`
and `updateObservable`.

## What is emitted

| TypeScript | BrightScript |
| --- | --- |
| `this.x` where `x` is `@observableField` | `m.getField("x")` |
| `this.x = v` | `m.setField("x", v)` |
| `this.x += 1`, `this.x++` | `m.setField("x", m.getField("x") + 1)` |
| `this.other` where `other` is `@observable` | `m.getField("other")` |
| `this.other = v` | `m.setObservableStateField("other", v)` |
| `@observable(['a']) other?: T` in the constructor | `m.other = hs_core_setObservable(m, invalid, "other", ["a"])` |
| `@observable() other?: T` | the field list is `["__internalState"]`, which receives every field |

Reads and writes from another class or file lower the same way, because the
field type is resolved from the declaring class.

## Field initialisers

For a class with `HsObservable` among its ancestors, an initialised decorated
field is stored through observable state, as the TypeScript decorators do:

```ts
class Player extends HsObservable {
  @observableField position = 0;
  @observableField(true) tick = 0;
}

class Screen extends HsObservable {
  @observable(['position']) player = new Player();
}
```

```brightscript
m.setField("position", 0)
m.onlyNotifyOnChangeKeys["tick"] = true
m.setField("tick", 0)

m.setField("player", hs_core_setObservable(m, __hs_m_Models_1().Player(), "player", [
  "position"
]))
```

The default is therefore present in `getData()` straight after construction,
and a first write of `undefined` clears the field and notifies observers.
In compiler 1.52.0 and earlier the initialiser was a raw `m.position = 0`, so
that first clear was dropped.

The ancestor is matched by the class name `HsObservable`. A base imported under
an alias, or referenced as `ns.HsObservable`, keeps the raw assignment. Classes
with no such ancestor, including views, are unchanged.

## Field lists are per instance

`hs_core_setObservable` registers the field list in each constructor, after the
parent constructor has run. A subclass therefore has its parent's observed
fields plus its own, and two sibling classes that declare the same field name
with different lists do not affect each other.

## Accessor pairs and `super`

A getter and setter pair compiles to `get_<name>` and `set_<name>` functions.
An override can forward to its parent:

```ts
class TracedViewModel extends HsViewModel {
  override get focus(): string { return super.focus; }
  override set focus(target: string) { super.focus = target; }
}
```

```brightscript
instance.super1_get_focus = instance.get_focus
instance.get_focus = function()
  return m.super1_get_focus()
end function

instance.super1_set_focus = instance.set_focus
instance.set_focus = function(target)
  m.super1_set_focus(target)
  return invalid
end function
```

Compound writes such as `super.amount += value` read through the parent getter
and write through the parent setter.

Forwarding is supported inside an accessor of the same name. Reading
`super.<accessor>` from a method with a different name is not supported.

## Tests and proof

- `src/tests/decorators/observable-view-model-decorators.test.ts` asserts the
  emitted BrightScript and the run-time behaviour for each case above.
- `src/tests/decorators/observable-model-decorators.test.ts` covers a model
  observing a model with a hand-written base class.
- The `ViewModel Cascade` rig in `hosanna-ui` runs a three-level chain (view,
  screen model, playback model, player) and prints a self-check on screen and
  in the device log with the `[VM-CASCADE]` prefix.

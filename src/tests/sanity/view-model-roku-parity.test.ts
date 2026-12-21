import { it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

it('sanity: optional string split returns the pieces or short-circuits', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/main.ts', `// hs:no-module
      function separator(calls: number[]): string {
        calls.push(1);
        return ",";
      }
      function parse(font: string | undefined, calls: number[]) {
        return font?.split(separator(calls));
      }
      function configuredFont(font?: string) { return font?.split(","); }
      function _main() {
        const calls: number[] = [];
        const missing = parse(undefined, calls);
        const present = parse("regular,32", calls);
        ht_return([
          ht_testResult(configuredFont(undefined), undefined),
          ht_testResult(configuredFont("regular,32"), ["regular", "32"]),
          ht_testResult(missing, undefined),
          ht_testResult(present, ["regular", "32"]),
          ht_testResult(calls.length, 1),
        ]);
      }
    `),
  ]);
});

it('sanity: lifecycle calls accept derived overrides with fewer parameters', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/models.ts', `
      export class Screen {
        result = "base";
        start(context?: string): void { this.result = "base"; }
      }
      export class SimpleScreen extends Screen {
        override start(): void { this.result = "simple"; }
      }
      export class ContextScreen extends Screen {
        override start(context?: string): void { this.result = context; }
      }
      export function openScreen(screen: Screen) { screen.start("guide"); }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { SimpleScreen, ContextScreen, openScreen } from "./models";
      function _main() {
        const simple = new SimpleScreen();
        const contextual = new ContextScreen();
        openScreen(contextual);
        openScreen(simple);
        ht_return([
          ht_testResult(contextual.result, "guide"),
          ht_testResult(simple.result, "simple"),
        ]);
      }
    `),
  ]);
});

it('sanity: reads getters and stored fields through the same interface', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/source.ts', `
      export interface Source { readonly channel: string; }
      export class DeclaredGuide implements Source {
        get channel(): string { return "declared"; }
      }
      export class Guide {
        selection = "first";
        get channel(): string { return this.selection; }
      }
      export function readChannel(source: Source): string { return source.channel; }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { Guide, DeclaredGuide, readChannel } from "./source";
      function _main() {
        const guide = new Guide();
        const stored = { channel: "one", get_channel: () => "ordinary method" };
        const initial = [readChannel(guide), readChannel(stored)];
        guide.selection = "second";
        stored.channel = "two";
        ht_return([
          ht_testResult(readChannel(new DeclaredGuide()), "declared"),
          ht_testResult(initial, ["first", "one"]),
          ht_testResult([readChannel(guide), readChannel(stored)], ["second", "two"]),
        ]);
      }
    `),
  ]);
});

it('sanity: mounting a pooled view preserves its keyed observable field', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/views.ts', `
      export function observable(fields: string[]): PropertyDecorator { return () => {}; }
      export class FollowState {
        followed = false;
        observer?: BaseView;
        setFollowed(value: boolean) {
          this.followed = value;
          if (this.observer) this.observer.dirty = true;
        }
      }
      export class BaseView {
        fields: Record<string, FollowState> = {};
        decoratedObservables: Record<string, string[]> = {};
        dirty = false;
        registerObservableField(key: string, fields: string[]) { this.decoratedObservables[key] = fields; }
        getField(key: string) {
          if (this.fields.hasOwnProperty(key)) return this.fields[key];
          return (this as unknown as Record<string, FollowState>)[key];
        }
        updateObservable(key: string, value?: FollowState) {
          const old = this.fields[key];
          if (old) old.observer = undefined;
          if (value) value.observer = this;
          return value;
        }
        setObservableStateField(key: string, value?: FollowState) {
          this.fields[key] = this.updateObservable(key, value);
        }
        mount() {
          const initial: Record<string, FollowState> = {};
          for (const key in this.decoratedObservables) {
            initial[key] = (this as unknown as Record<string, FollowState>)[key];
          }
          for (const key in this.decoratedObservables) this.setObservableStateField(key, initial[key]);
        }
      }
      export interface RowSource { following?: FollowState; }
      export function readModel(source: RowSource) { return source.following; }
      export class Row extends BaseView {
        @observable(["followed"]) following?: FollowState;
      }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { FollowState, Row, readModel } from "./views";
      function _main() {
        const row = new Row();
        const model = new FollowState();
        row.following = model;
        const before = row.following === model;
        row.mount();
        model.setFollowed(true);
        ht_return([
          ht_testResult(before, true),
          ht_testResult(readModel(row) === model, true),
          ht_testResult(readModel({ following: model }) === model, true),
          ht_testResult(row.following === model, true),
          ht_testResult(row.dirty, true),
        ]);
      }
    `),
  ]);
});

it('sanity: Error subclasses construct cleanly and match instanceof Error and subclass', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/errors.ts', `
      export class PageServiceError extends Error {
        readonly reason: string;
        constructor(reason: string) {
          super(\`The page service \${reason} the read.\`);
          this.reason = reason;
        }
      }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { PageServiceError } from "./errors";
      function _main() {
        const err = new PageServiceError("refused");
        ht_return([
          ht_testResult(err.reason, "refused"),
          ht_testResult(err.message, "The page service refused the read."),
          ht_testResult(err instanceof PageServiceError, true),
          ht_testResult(err instanceof Error, true),
        ]);
      }
    `),
  ]);
});

it('sanity: resolves inherited getters on unions of subclasses and nullable classes', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/pages.ts', `
      export class BasePage {
        private ready = false;
        markReady() { this.ready = true; }
        get hasPage(): boolean { return this.ready; }
      }
      export class FeedPage extends BasePage {
        kind = "feed";
      }
      export class ExplorePage extends BasePage {
        kind = "explore";
      }
      export function checkUnion(useFeed: boolean, feed: FeedPage, explore: ExplorePage): boolean {
        const wrapper = useFeed ? feed : explore;
        return wrapper.hasPage;
      }
      export function checkNullable(page: FeedPage | undefined): boolean {
        return page ? page.hasPage : false;
      }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { FeedPage, ExplorePage, checkUnion, checkNullable } from "./pages";
      function _main() {
        const feed = new FeedPage();
        const explore = new ExplorePage();
        explore.markReady();
        ht_return([
          ht_testResult(checkUnion(true, feed, explore), false),
          ht_testResult(checkUnion(false, feed, explore), true),
          ht_testResult(checkNullable(undefined), false),
          ht_testResult(checkNullable(feed), false),
        ]);
      }
    `),
  ]);
});

it('sanity: compares and enumerates plain objects carrying count and keys properties', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/main.ts', `// hs:no-module
      function compare(a: unknown, b: unknown): boolean {
        return a === b;
      }
      function _main() {
        const first = { library: { list: "history", count: 20 } };
        const second = { library: { list: "history", count: 1 } };
        const same = { library: { list: "history", count: 20 } };
        const withKeys = { keys: ["a", "b"], count: 2 };
        const withKeysDiff = { keys: ["a", "b"], count: 3 };
        ht_return([
          ht_testResult(compare(first, second), false),
          ht_testResult(compare(first, same), true),
          ht_testResult(compare(withKeys, withKeysDiff), false),
          ht_testResult(Object.keys(withKeys).length, 2),
        ]);
      }
    `),
  ]);
});

it('sanity: lowers array methods on readonly arrays, tuples, nullable arrays, and RegExpMatchArray', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/arrays.ts', `
      const SCALES = [1, 2, 3] as const;
      export interface Feed {
        sections?: readonly { kind: string }[] | null;
      }
      export function collectKinds(feed?: Feed | null): string[] {
        const out: string[] = [];
        if (Array.isArray(feed?.sections)) {
          feed.sections.forEach((section: { kind: string }) => {
            out.push(section.kind);
          });
        }
        return out;
      }
      export function doubledScales(): number[] {
        return SCALES.map(scale => scale * 2);
      }
      export function extractTokens(input: string): string[] {
        const matches = input.match(/\\$\\{data\\.([^}]+)\\}/g) ?? [];
        return matches.map(match => String(match).replace(/\\$\\{data\\.([^}]+)\\}/, '$1'));
      }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { collectKinds, doubledScales, extractTokens } from "./arrays";
      function _main() {
        const kinds = collectKinds({ sections: [{ kind: "FEATURED" }, { kind: "SHORTS" }] });
        const scales = doubledScales();
        const tokens = extractTokens("hi \${data.title} and \${data.subtitle}");
        ht_return([
          ht_testResult(kinds.join(","), "FEATURED,SHORTS"),
          ht_testResult(scales.join(","), "2,4,6"),
          ht_testResult(tokens.join(","), "title,subtitle"),
        ]);
      }
    `),
  ]);
});

it('sanity: nested ternary inside closure does not pass outer-scope vars or property names as local args', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/ternary.ts', `
      function translate(key: string): string {
        return key.toUpperCase();
      }
      export function labelSections(sections: readonly string[], privateRows: boolean): string[] {
        const labels: string[] = [];
        sections.forEach(kind => {
          labels.push(kind === 'SHORTS' ? translate('shorts') : privateRows ? translate('continue') : '');
        });
        return labels;
      }
      export function selectLoad(offline: boolean, prefetched?: { load: string }): string {
        const load = offline ? 'cached' : prefetched ? prefetched.load : translate('fresh');
        return load;
      }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { labelSections, selectLoad } from "./ternary";
      function _main() {
        const pub = labelSections(["FEATURED", "SHORTS"], false);
        const priv = labelSections(["CONTINUE", "SHORTS"], true);
        ht_return([
          ht_testResult(pub.join("|"), "|SHORTS"),
          ht_testResult(priv.join("|"), "CONTINUE|SHORTS"),
          ht_testResult(selectLoad(false, undefined), "FRESH"),
          ht_testResult(selectLoad(false, { load: "prefetched" }), "prefetched"),
          ht_testResult(selectLoad(true, undefined), "cached"),
        ]);
      }
    `),
  ]);
});

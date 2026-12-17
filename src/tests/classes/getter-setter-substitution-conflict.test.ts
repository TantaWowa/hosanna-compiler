import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Getter/Setter Substitution Conflict Tests', async () => {

  describe('Getter substitution overridden by setter substitution', async () => {

    it('should correctly transpile assignment between getter and setter properties', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/LanguageManager.ts',
          `export class LanguageManager {
            private _languageCode?: string;

            get languageCode(): string {
              if (!this._languageCode) {
                this.loadStoredLanguage();
              }
              return this._languageCode || 'en-US';
            }

            private loadStoredLanguage(): void {
              // Simulate loading from storage
              this._languageCode = 'en-US';
            }
          }
        `),
        new HsTestFile('source/Profile.ts',
          `export class Profile {
            private _languageCode: string = 'en-US';

            get languageCode(): string {
              return this._languageCode;
            }

            set languageCode(value: string) {
              this._languageCode = value;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { LanguageManager } from './LanguageManager';
          import { Profile } from './Profile';

          export class SomeClass {
            private languageManager = new LanguageManager();

            public doSomething() {
              const profile = new Profile();

              // This assignment should work correctly
              profile.languageCode = this.languageManager.languageCode;
            }
          }

          function _main(){
            const instance = new SomeClass();
            instance.doSomething();

            ht_return([ht_testResult(true, true)]);
          }
        `),
      ]);
    });

    it('should handle compound assignments with getter/setter properties', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Counter.ts',
          `export class Counter {
            private _value: number = 0;

            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              this._value = newValue;
            }
          }
        `),
        new HsTestFile('source/Incrementer.ts',
          `export class Incrementer {
            private _amount: number = 1;

            get amount(): number {
              return this._amount;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Counter } from './Counter';
          import { Incrementer } from './Incrementer';

          function _main(){
            const counter = new Counter();
            const incrementer = new Incrementer();

            // Compound assignment: getter + setter
            counter.value += incrementer.amount;

            ht_return([ht_testResult(counter.value, 1)]);
          }
        `),
      ]);
    });

    it('should handle unary operators on getter/setter properties', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Counter.ts',
          `export class Counter {
            private _value: number = 10;

            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              this._value = newValue;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Counter } from './Counter';

          function _main(){
            const counter = new Counter();

            // Unary increment on setter property
            counter.value++;

            ht_return([ht_testResult(counter.value, 11)]);
          }
        `),
      ]);
    });
  });
});

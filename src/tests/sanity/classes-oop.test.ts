import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Classes & OOP', async () => {

  it('sanity: class instantiation and methods', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/TestClass.ts', `
export class TestClass {
  private value: number = 42;

  getValue(): number {
    return this.value;
  }

  setValue(newValue: number): void {
    this.value = newValue;
  }
}

export class ParentClass {
  protected parentValue: number = 42;

  getParentValue(): number {
    return this.parentValue;
  }
}

export class ChildClass extends ParentClass {
  private childValue: number = 100;

  getValue(): number {
    return this.childValue;
  }

  getCombinedValue(): number {
    return this.childValue + this.getParentValue();
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { TestClass, ChildClass } from './TestClass';

function _main(){
  // Scenario 1: Basic class instantiation and methods
  const instance = new TestClass();
  const initialValue = instance.getValue(); // Should be 42
  instance.setValue(99);
  const modifiedValue = instance.getValue(); // Should be 99

  // Scenario 2: Class inheritance with method calls
  const child = new ChildClass();
  const childValue = child.getValue(); // Should be 100
  const parentValue = child.getParentValue(); // Should be 42
  const combinedValue = child.getCombinedValue(); // Should be 142

  ht_return([
    ht_testResult(initialValue, 42),
    ht_testResult(modifiedValue, 99),
    ht_testResult(childValue, 100),
    ht_testResult(parentValue, 42),
    ht_testResult(combinedValue, 142)
  ]);
}
      `)
    ]);
  });

  it('sanity: getters, setters and constructors', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/AdvancedClass.ts', `
export class GetterSetterClass {
  private _value: string = "default";

  get value(): string {
    return this._value;
  }

  set value(newValue: string) {
    this._value = newValue;
  }
}

export class ConstructorParamClass {
  public readonly message: string;
  public optionalField?: number;

  constructor(message: string, optional?: number) {
    this.message = message;
    this.optionalField = optional;
  }

  getMessage(): string {
    return this.message;
  }
}

export class ComplexClass extends ConstructorParamClass {
  private data: number[];

  constructor(message: string, data: number[] = []) {
    super(message);
    this.data = data;
  }

  addData(item: number): void {
    this.data.push(item);
  }

  getDataSum(): number {
    return this.data.reduce((sum, item) => sum + item, 0);
  }

  getMessage(): string {
    return super.getMessage() + " (extended)";
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { GetterSetterClass, ConstructorParamClass, ComplexClass } from './AdvancedClass';

function _main(){
  // Scenario 1: Getters and setters
  const getterSetter = new GetterSetterClass();
  const initial = getterSetter.value; // Should be "default"
  getterSetter.value = "modified";
  const modified = getterSetter.value; // Should be "modified"

  // Scenario 2: Constructor with required parameter
  const paramClass = new ConstructorParamClass("hello");
  const message = paramClass.message; // Should be "hello"
  const methodMessage = paramClass.getMessage(); // Should be "hello"

  // Scenario 3: Constructor with optional parameter
  const optionalClass = new ConstructorParamClass("world", 42);
  const optionalMessage = optionalClass.message; // Should be "world"
  const optionalField = optionalClass.optionalField; // Should be 42

  // Scenario 4: Inheritance with constructor and super calls
  const complex = new ComplexClass("test", [1, 2, 3]);
  complex.addData(4);
  const sum = complex.getDataSum(); // Should be 10 (1+2+3+4)
  const extendedMessage = complex.getMessage(); // Should be "test (extended)"

  ht_return([
    ht_testResult(initial, "default"),
    ht_testResult(modified, "modified"),
    ht_testResult(message, "hello"),
    ht_testResult(methodMessage, "hello"),
    ht_testResult(optionalMessage, "world"),
    ht_testResult(optionalField, 42),
    ht_testResult(sum, 10),
    ht_testResult(extendedMessage, "test (extended)")
  ]);
}
      `)
    ]);
  });

  it('sanity: advanced class features', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/AdvancedFeatures.ts', `
export class MethodOverriding {
  getType(): string {
    return "base";
  }

  processData(data: string): string {
    return data.toUpperCase();
  }
}

export class DerivedClass extends MethodOverriding {
  private multiplier: number = 2;

  getType(): string {
    return "derived";
  }

  processData(data: string): string {
    const baseResult = super.processData(data);
    return baseResult + " (multiplied: " + (data.length * this.multiplier) + ")";
  }

  getMultiplier(): number {
    return this.multiplier;
  }
}

export class GenericClass<T> {
  private items: T[] = [];

  addItem(item: T): void {
    this.items.push(item);
  }

  getCount(): number {
    return this.items.length;
  }

  getFirst(): T | undefined {
    return this.items[0];
  }
}

export class CompositionExample {
  private stringProcessor: MethodOverriding;
  private numbers: GenericClass<number>;

  constructor() {
    this.stringProcessor = new MethodOverriding();
    this.numbers = new GenericClass<number>();
  }

  process(input: string): string {
    this.numbers.addItem(input.length);
    return this.stringProcessor.processData(input);
  }

  getProcessedCount(): number {
    return this.numbers.getCount();
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { MethodOverriding, DerivedClass, GenericClass, CompositionExample } from './AdvancedFeatures';

function _main(){
  // Scenario 1: Method overriding
  const base = new MethodOverriding();
  const baseType = base.getType(); // Should be "base"
  const baseProcessed = base.processData("hello"); // Should be "HELLO"

  const derived = new DerivedClass();
  const derivedType = derived.getType(); // Should be "derived"
  const derivedProcessed = derived.processData("hello"); // Should be "HELLO (multiplied: 10)"
  const multiplier = derived.getMultiplier(); // Should be 2

  // Scenario 2: Generic-like class usage
  const stringList = new GenericClass<string>();
  stringList.addItem("first");
  stringList.addItem("second");
  const stringCount = stringList.getCount(); // Should be 2
  const firstString = stringList.getFirst(); // Should be "first"

  const numberList = new GenericClass<number>();
  numberList.addItem(42);
  numberList.addItem(99);
  const numberCount = numberList.getCount(); // Should be 2
  const firstNumber = numberList.getFirst(); // Should be 42

  // Scenario 3: Class composition
  const composer = new CompositionExample();
  const composedResult = composer.process("test"); // Should be "TEST"
  const processedCount = composer.getProcessedCount(); // Should be 1

  ht_return([
    ht_testResult(baseType, "base"),
    ht_testResult(baseProcessed, "HELLO"),
    ht_testResult(derivedType, "derived"),
    ht_testResult(derivedProcessed, "HELLO (multiplied: 10)"),
    ht_testResult(multiplier, 2),
    ht_testResult(stringCount, 2),
    ht_testResult(firstString, "first"),
    ht_testResult(numberCount, 2),
    ht_testResult(firstNumber, 42),
    ht_testResult(composedResult, "TEST"),
    ht_testResult(processedCount, 1)
  ]);
}
      `)
    ]);
  });
});

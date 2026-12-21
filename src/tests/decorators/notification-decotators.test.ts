import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('notification decorators', async () => {
  describe('onNotification', async () => {
    it('registers a class for notifications, if onNotification is decorating a method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { NotificationTester, UserNotification } from './View';
              function _main() {
                const v = new NotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 2),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
         export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }

          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
              export class NotificationTester {
                profileChangedValue = undefined;
                profileCreatedValue = undefined;

                normalFunction(field: string) {
                }

                @onNotification(UserNotification.ProfileChanged)
                onProfileChanged(notification: any) {
                  this.profileChangedValue = notification;
                }

                @onNotification(UserNotification.ProfileCreated)
                onProfileCreated(notification: any) {
                  this.profileCreatedValue = notification;
                }
            }
            `),
      ]);

    });

    it('has no notificationHandlers if no methods are decorated', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { NotificationTester } from './View';
              function _main() {
                const v = new NotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, undefined),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }

            // no methods decorated with onNotification
          }
          `),
      ]);
    });

    it('adds notificaiton handlers in extended class, where notification handler was in super class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { ExtendedNotificationTester, UserNotification } from './View';
              function _main() {
                const v = new ExtendedNotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 2),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }

            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }

            @onNotification(UserNotification.ProfileCreated)
            onProfileCreated(notification: any) {
              this.profileCreatedValue = notification;
            }
          }
          export class ExtendedNotificationTester extends NotificationTester {
          }
          `),
      ]);
    });
    it('adds notificaiton handlers in extended class, where notification handler was in extended class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { ExtendedNotificationTester, UserNotification } from './View';
              function _main() {
                const v = new ExtendedNotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 2),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }
          }
          export class ExtendedNotificationTester extends NotificationTester {
            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }

            @onNotification(UserNotification.ProfileCreated)
            onProfileCreated(notification: any) {
              this.profileCreatedValue = notification;
            }
          }
          `),
      ]);
    });

    it('adds notificaiton handlers in extended class, where notification handler was in super class and extended class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { ExtendedNotificationTester, UserNotification } from './View';
              function _main() {
                const v = new ExtendedNotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 3),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }

            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }

            @onNotification(UserNotification.ProfileCreated)
            onProfileCreated(notification: any) {
              this.profileCreatedValue = notification;
            }
          }
          export class ExtendedNotificationTester extends NotificationTester {
            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged2(notification: any) {
              this.profileChangedValue = notification;
            }

            @onNotification(UserNotification.ProfileCreated)
            onProfileCreated(notification: any) {
              this.profileCreatedValue = notification;
            }
          }
          `),
      ]);
    });

    it('does not duplicate notification handlers in extended class when  method is overridden', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { ExtendedNotificationTester, UserNotification } from './View';
              function _main() {
                const v = new ExtendedNotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 2),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }

            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }

            @onNotification(UserNotification.ProfileCreated)
            onProfileCreated(notification: any) {
              this.profileCreatedValue = notification;
            }
          }
          export class ExtendedNotificationTester extends NotificationTester {
            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }

            // no override of profile created
          }
          `),
      ]);
    });

    it('supports multiple decorators on a single method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { NotificationTester, UserNotification } from './View';
              function _main() {
                const v = new NotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 2),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export function anotherDecorator() {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }

            @onNotification(UserNotification.ProfileChanged)
            @anotherDecorator()
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }

            @onNotification(UserNotification.ProfileCreated)
            @anotherDecorator()
            onProfileCreated(notification: any) {
              this.profileCreatedValue = notification;
            }
          }
          `),
      ]);
    });

    it('supports multiple notification handlers on a single method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { NotificationTester, UserNotification } from './View';
              function _main() {
                const v = new NotificationTester();

                ht_return([
                  ht_testResult(true, true),
                  // hs:disable-next-line HS-1163
                  ht_testResult((v as any).notificationHandlers?.length, 2),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(notificationName: string) {
            return function (target: any, propertyKey: string) {
              // no-op: handled at compile time
            };
          }
          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }
          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {
            }

            @onNotification(UserNotification.ProfileChanged)
            @onNotification(UserNotification.ProfileCreated)
            onProfileChanged(notification: any) {
              this.profileChangedValue = notification;
            }
          }
          `),
      ]);
    });


    it('throws OnNotificationInvalidArgumentCount diagnostic, if there is no argument', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { NotificationTester } from './View';
            function _main() {
              const v = new NotificationTester();
              ht_return([
                ht_testResult(true, true),
                ht_testResult((v as any).notificationHandlers?.length, undefined),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(_name: any) {
            return function (target: any, propertyKey: string) {
              // no-op: compile-time only
            };
          }

          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }

          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {}

            // This method lacks the required parameter
            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged() {
              this.profileChangedValue = true; // changed to avoid TS compile error
            }
          }
          `),
      ], /OnNotificationInvalidArgumentCount.*/);
    });

    it('throws OnNotificationInvalidArgumentCount diagnostic, if there is 2  arguments', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { NotificationTester } from './View';
            function _main() {
              const v = new NotificationTester();
              ht_return([
                ht_testResult(true, true),
                ht_testResult((v as any).notificationHandlers?.length, undefined),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function onNotification(_name: any) {
            return function (target: any, propertyKey: string) {
              // no-op: compile-time only
            };
          }

          export enum UserNotification {
            ProfileChanged = "user.profileChanged",
            ProfileCreated = "user.profileCreated",
          }

          export class NotificationTester {
            profileChangedValue = undefined;
            profileCreatedValue = undefined;

            normalFunction(field: string) {}

            // This method has too many parameters
            @onNotification(UserNotification.ProfileChanged)
            onProfileChanged(notification: any, extraParam: any) {
              this.profileChangedValue = notification; // changed to avoid TS compile error
            }
          }
          `),
      ], /OnNotificationInvalidArgumentCount.*/);
    });
  });
});
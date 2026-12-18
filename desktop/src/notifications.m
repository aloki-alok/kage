#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>

typedef void (*OpenChat)(const char *);
@interface KageAlerts : NSObject <UNUserNotificationCenterDelegate>
@property(nonatomic) OpenChat openChat;
@end

@implementation KageAlerts
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))finish {
    UNNotificationPresentationOptions shown = UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList;
    finish(notification.request.content.sound ? shown | UNNotificationPresentationOptionSound : shown);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))finish {
    NSString *key = response.notification.request.content.userInfo[@"key"];
    BOOL opens = [response.actionIdentifier isEqual:UNNotificationDefaultActionIdentifier] || [response.actionIdentifier isEqual:@"open"];
    if (opens && [key isKindOfClass:NSString.class]) {
        self.openChat(key.UTF8String);
    }
    finish();
}
@end

void kage_listen(OpenChat openChat) {
    static KageAlerts *delegate;
    delegate = [KageAlerts new];
    delegate.openChat = openChat;
    UNUserNotificationCenter.currentNotificationCenter.delegate = delegate;
}

enum Permission { Unknown, Ask, Denied, Quiet, Granted };

int kage_permission(bool request) {
    @autoreleasepool {
        UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block enum Permission result = Unknown;
        void (^read)(void) = ^{
            [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
                if (settings.authorizationStatus == UNAuthorizationStatusNotDetermined) result = Ask;
                else if (settings.authorizationStatus == UNAuthorizationStatusDenied) result = Denied;
                else if (settings.alertSetting != UNNotificationSettingEnabled || settings.alertStyle == UNAlertStyleNone) result = Quiet;
                else result = Granted;
                dispatch_semaphore_signal(done);
            }];
        };
        if (request) {
            [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionBadge | UNAuthorizationOptionSound
                                  completionHandler:^(BOOL granted, NSError *error) {
                if (error || !granted) { result = error ? Unknown : Denied; dispatch_semaphore_signal(done); }
                else read();
            }];
        } else read();
        if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, (request ? 60LL : 5LL) * NSEC_PER_SEC))) return Unknown;
        return result;
    }
}

static NSString *text(NSDictionary *plan, NSString *field) {
    id value = plan[field];
    return [value isKindOfClass:NSString.class] ? value : @"";
}

static NSString *category(NSArray *buttons) {
    static NSMutableDictionary<NSString *, UNNotificationCategory *> *known;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ known = [NSMutableDictionary new]; });
    NSMutableArray *actions = [NSMutableArray new];
    NSMutableArray *labels = [NSMutableArray new];
    for (id button in [buttons isKindOfClass:NSArray.class] ? buttons : @[]) {
        if (![button isKindOfClass:NSDictionary.class]) continue;
        NSString *label = text(button, @"label"), *name = text(button, @"id");
        if (!label.length || !name.length) continue;
        [actions addObject:[UNNotificationAction actionWithIdentifier:name title:label options:UNNotificationActionOptionForeground]];
        [labels addObject:[NSString stringWithFormat:@"%@=%@", name, label]];
    }
    if (!actions.count) return nil;
    NSString *identifier = [labels componentsJoinedByString:@"|"];
    @synchronized (known) {
        if (!known[identifier]) {
            known[identifier] = [UNNotificationCategory categoryWithIdentifier:identifier actions:actions intentIdentifiers:@[] options:0];
            [UNUserNotificationCenter.currentNotificationCenter setNotificationCategories:[NSSet setWithArray:known.allValues]];
        }
    }
    return identifier;
}

bool kage_notify(const char *json) {
    @autoreleasepool {
        NSData *data = [NSData dataWithBytes:json length:strlen(json)];
        NSDictionary *plan = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if (![plan isKindOfClass:NSDictionary.class]) return false;
        UNMutableNotificationContent *content = [UNMutableNotificationContent new];
        content.title = text(plan, @"title");
        content.body = text(plan, @"body");
        content.threadIdentifier = text(plan, @"threadId");
        if ([plan[@"sound"] isEqual:@YES]) content.sound = UNNotificationSound.defaultSound;
        if (text(plan, @"open").length) content.userInfo = @{@"key": text(plan, @"open")};
        NSString *buttons = category(plan[@"buttons"]);
        if (buttons) content.categoryIdentifier = buttons;
        UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:NSUUID.UUID.UUIDString content:content trigger:nil];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block bool accepted = false;
        [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:request withCompletionHandler:^(NSError *error) {
            accepted = error == nil;
            dispatch_semaphore_signal(done);
        }];
        return dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 5LL * NSEC_PER_SEC)) == 0 && accepted;
    }
}

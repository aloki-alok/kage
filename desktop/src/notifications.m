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
    finish(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))finish {
    NSString *key = response.notification.request.content.userInfo[@"key"];
    if ([response.actionIdentifier isEqual:UNNotificationDefaultActionIdentifier] && [key isKindOfClass:NSString.class]) {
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

bool kage_notify(const char *title, const char *body, const char *key) {
    @autoreleasepool {
        UNMutableNotificationContent *content = [UNMutableNotificationContent new];
        content.sound = UNNotificationSound.defaultSound;
        content.title = [NSString stringWithUTF8String:title];
        content.body = [NSString stringWithUTF8String:body];
        if (key[0]) content.userInfo = @{@"key": [NSString stringWithUTF8String:key]};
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

#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#include <stdbool.h>

extern bool guild_search_allowed(const void *);
extern bool guild_search_submit(void *, uint64_t, const uint8_t *, size_t);
extern void guild_search_cancel(void *);
extern void guild_search_release(void *);

@interface GuildSearchPanel : NSObject <WKNavigationDelegate>
@property(nonatomic) void *context;
@property(nonatomic) uint64_t request;
@property(nonatomic, copy) NSString *scope;
@property(nonatomic, copy) NSDictionary<NSString *, NSString *> *labels;
@property(nonatomic, strong) NSPanel *sheet;
@property(nonatomic, weak) NSWindow *parent;
@property(nonatomic, strong) NSStackView *stack;
@property(nonatomic, strong) NSTextField *question;
@property(nonatomic, strong) NSTextField *status;
@property(nonatomic, strong) NSButton *send;
@property(nonatomic, strong) NSButton *reset;
@property(nonatomic, strong) NSView *resultSlot;
@property(nonatomic, strong) WKWebView *result;
- (void)present;
- (void)dismiss;
- (void)display:(NSString *)html;
@end

// Main-thread only. Request IDs are never reused when a panel is closed or reset.
static GuildSearchPanel *active;
static uint64_t nextRequest;

@implementation GuildSearchPanel
- (NSButton *)button:(NSString *)label action:(SEL)action {
    return [NSButton buttonWithTitle:self.labels[label] target:self action:action];
}

- (void)present {
    self.sheet = [[NSPanel alloc] initWithContentRect:NSMakeRect(0, 0, 610, 500)
        styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    self.sheet.title = self.labels[@"title"];
    self.sheet.restorable = NO;
    self.sheet.releasedWhenClosed = NO;
    self.sheet.tabbingMode = NSWindowTabbingModeDisallowed;
    NSTextField *notice = [NSTextField wrappingLabelWithString:self.labels[@"notice"]];
    self.question = [NSTextField textFieldWithString:@""];
    self.question.placeholderString = self.labels[@"question"];
    self.question.accessibilityLabel = self.labels[@"question"];
    self.question.allowsEditingTextAttributes = NO;
    self.question.automaticTextCompletionEnabled = NO;
    self.status = [NSTextField wrappingLabelWithString:@""];
    self.send = [self button:@"send" action:@selector(submit)];
    self.reset = [self button:@"reset" action:@selector(clear)];
    NSButton *close = [self button:@"close" action:@selector(dismiss)];
    close.keyEquivalent = @"\033";
    NSStackView *buttons = [NSStackView stackViewWithViews:@[self.send,self.reset,close]];
    buttons.orientation = NSUserInterfaceLayoutOrientationHorizontal;
    NSView *space = [NSView new];
    self.resultSlot = space;
    [space setContentHuggingPriority:1 forOrientation:NSLayoutConstraintOrientationVertical];
    self.stack = [NSStackView stackViewWithViews:@[notice,self.question,buttons,self.status,space]];
    self.stack.orientation = NSUserInterfaceLayoutOrientationVertical;
    self.stack.alignment = NSLayoutAttributeLeading;
    self.stack.spacing = 10;
    self.stack.translatesAutoresizingMaskIntoConstraints = NO;
    NSView *content = self.sheet.contentView;
    [content addSubview:self.stack];
    [NSLayoutConstraint activateConstraints:@[
        [self.stack.topAnchor constraintEqualToAnchor:content.topAnchor constant:18],
        [self.stack.bottomAnchor constraintEqualToAnchor:content.bottomAnchor constant:-18],
        [self.stack.leadingAnchor constraintEqualToAnchor:content.leadingAnchor constant:18],
        [self.stack.trailingAnchor constraintEqualToAnchor:content.trailingAnchor constant:-18],
        [notice.widthAnchor constraintEqualToAnchor:self.stack.widthAnchor],
        [space.widthAnchor constraintEqualToAnchor:self.stack.widthAnchor],
        [self.status.widthAnchor constraintEqualToAnchor:self.stack.widthAnchor],
        [self.question.widthAnchor constraintEqualToAnchor:self.stack.widthAnchor]]];
    [self clear];
    NSNotificationCenter *local = NSNotificationCenter.defaultCenter;
    [local addObserver:self selector:@selector(ownerGone:) name:NSWindowWillCloseNotification object:self.parent];
    NSNotificationCenter *workspace = NSWorkspace.sharedWorkspace.notificationCenter;
    for (NSString *name in @[NSWorkspaceWillSleepNotification, NSWorkspaceSessionDidResignActiveNotification,
                              NSWorkspaceScreensDidSleepNotification]) {
        [workspace addObserver:self selector:@selector(ownerGone:) name:name object:nil];
    }
    [NSDistributedNotificationCenter.defaultCenter addObserver:self selector:@selector(ownerGone:)
        name:@"com.apple.screenIsLocked" object:nil suspensionBehavior:NSNotificationSuspensionBehaviorDeliverImmediately];
    __weak GuildSearchPanel *weakSelf = self;
    [self.parent beginSheet:self.sheet completionHandler:^(__unused NSModalResponse response) { [weakSelf dismiss]; }];
    [self.sheet makeFirstResponder:self.question];
}

- (void)ownerGone:(NSNotification *)notification { [self dismiss]; }

- (void)discardResult {
    self.result.navigationDelegate = nil;
    [self.result stopLoading];
    [self.result removeFromSuperview];
    self.result = nil;
}

- (void)clear {
    self.request = 0;
    guild_search_cancel(self.context);
    [self discardResult];
    self.question.stringValue = @"";
    self.question.enabled = guild_search_allowed(self.context);
    self.send.enabled = self.question.enabled;
    self.reset.enabled = NO;
    self.status.stringValue = self.send.enabled ? @"" : self.labels[@"denied"];
    [self.sheet makeFirstResponder:self.question];
}

- (void)dismiss {
    if (!self.context) return;
    self.request = 0;
    guild_search_release(self.context);
    self.context = NULL;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [NSWorkspace.sharedWorkspace.notificationCenter removeObserver:self];
    [NSDistributedNotificationCenter.defaultCenter removeObserver:self];
    [self discardResult];
    [self.sheet endEditingFor:nil];
    self.question.stringValue = @"";
    if (self.sheet.sheetParent) [self.sheet.sheetParent endSheet:self.sheet];
    [self.sheet orderOut:nil];
    if (active == self) active = nil;
}

- (void)submit {
    if (!self.send.enabled || self.request) return;
    if (!guild_search_allowed(self.context)) { [self clear]; return; }
    NSData *data = [self.question.stringValue dataUsingEncoding:NSUTF8StringEncoding];
    uint64_t token = ++nextRequest;
    if (!guild_search_submit(self.context, token, data.bytes, data.length)) {
        self.status.stringValue = self.labels[@"length"]; return;
    }
    self.request = token;
    self.send.enabled = NO;
    self.question.enabled = NO;
    self.reset.enabled = YES;
    self.status.stringValue = self.labels[@"loading"];
}

- (void)failed {
    [self discardResult];
    self.status.stringValue = self.labels[@"invalid"];
}

- (void)display:(NSString *)html {
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    if (@available(macOS 11.0, *)) config.defaultWebpagePreferences.allowsContentJavaScript = NO;
    else { [self failed]; return; }
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    self.result = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:config];
    self.result.navigationDelegate = self;
    self.result.allowsLinkPreview = NO;
    self.result.alphaValue = 0;
    self.result.accessibilityElement = NO;
    // Hide the whole view from keyboard and accessibility until the search chips are ready.
    self.result.hidden = YES;
    self.result.frame = self.resultSlot.bounds;
    self.result.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [self.resultSlot addSubview:self.result];
    [self.result loadHTMLString:html baseURL:nil];
}

- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    // Host-owned inspection. Page scripts stay disabled, and no IPC handlers are installed.
    NSString *check = @"(()=>{const host=document.getElementById('suggestions');const tpl=host.querySelector('template');"
                       "if(!host.shadowRoot && tpl) host.attachShadow({mode:'open'}).append(tpl.content.cloneNode(true));"
                       "const a=[...(host.shadowRoot?.querySelectorAll('a[href]')||[])];"
                       "return a.length>0 && a.every(e=>e.getBoundingClientRect().height>0 && e.getBoundingClientRect().width>0"
                       " && getComputedStyle(e).visibility==='visible' && (e.textContent.trim() || e.querySelector('svg')));})()";
    __weak GuildSearchPanel *weakSelf = self;
    if (@available(macOS 11.0, *)) [web evaluateJavaScript:check inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
        GuildSearchPanel *panel = weakSelf;
        if (!panel || panel.result != web) return;
        if (!guild_search_allowed(panel.context)) { [panel dismiss]; return; }
        if (error || ![ok isEqual:@YES]) { [panel failed]; return; }
        panel.status.stringValue = @"";
        web.hidden = NO;
        web.alphaValue = 1;
        web.accessibilityElement = YES;
    }];
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    if (action.navigationType == WKNavigationTypeOther && action.targetFrame.mainFrame
            && [url.absoluteString isEqualToString:@"about:blank"]) { decide(WKNavigationActionPolicyAllow); return; }
    decide(WKNavigationActionPolicyCancel);
    if (web == self.result && !web.hidden && action.navigationType == WKNavigationTypeLinkActivated
            && guild_search_allowed(self.context) && url.host.length && !url.user && !url.password
            && ( [url.scheme.lowercaseString isEqual:@"https"] || [url.scheme.lowercaseString isEqual:@"http"] )) {
        [NSWorkspace.sharedWorkspace openURL:url];
    }
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web { if (web == self.result) [self failed]; }
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (web == self.result && error.code != NSURLErrorCancelled) [self failed];
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (web == self.result && error.code != NSURLErrorCancelled) [self failed];
}
@end

bool guild_panel_open(void *parentPtr, void *context, const char *scope, const char *labels) {
    NSWindow *parent = (__bridge NSWindow *)parentPtr;
    [active dismiss];
    if (!parent || parent.attachedSheet) { guild_search_release(context); return false; }
    active = [GuildSearchPanel new];
    active.parent = parent;
    active.scope = @(scope);
    active.context = context;
    active.labels = [NSJSONSerialization JSONObjectWithData:[@(labels) dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    [active present];
    return true;
}

void guild_panel_close(const char *scope) { if ([active.scope isEqual:@(scope)]) [active dismiss]; }
void guild_panel_recheck(void) { if (active && !guild_search_allowed(active.context)) [active dismiss]; }
void guild_panel_deliver(uint64_t token, const char *html, const char *error) {
    if (!active || active.request != token || !token) return;
    if (!guild_search_allowed(active.context)) { [active dismiss]; return; }
    if (html) [active display:@(html)];
    else active.status.stringValue = active.labels[@(error)];
}

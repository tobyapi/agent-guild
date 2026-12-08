// Run the production AppKit sheet and WebKit navigation delegate with synthetic credentials and content.
#import "../private_search.m"

static bool allowed = true;
static uint64_t token;
static NSUInteger submissions, releases;
static NSString *sent;
bool guild_search_allowed(const void *ctx) { return allowed; }
bool guild_search_submit(void *ctx, uint64_t id, const uint8_t *bytes, size_t len) {
    submissions++;
    token = id;
    sent = [[NSString alloc] initWithBytes:bytes length:len encoding:NSUTF8StringEncoding];
    return allowed;
}
void guild_search_cancel(void *ctx) {}
void guild_search_release(void *ctx) { releases++; }

#define CHECK(expr) do { if (!(expr)) { fprintf(stderr, "failed at line %d\n", __LINE__); return 1; } } while(0)
static void pump(void) {
    [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
}

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc != 2 && !(argc == 3 && strcmp(argv[2],"--controls-only") == 0)) return 2;
        bool controlsOnly = argc == 3;
        NSString *labels = [NSString stringWithContentsOfFile:@(argv[1]) encoding:NSUTF8StringEncoding error:nil];
        CHECK(labels.length);
        // AppKit requires a login session and a WindowServer connection.
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [NSApp finishLaunching];
        NSWindow *parent = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,800,600)
            styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        [parent orderFront:nil];
        CHECK(guild_panel_open((__bridge void *)parent,(void *)1,"scope",labels.UTF8String));
        printf("AppKit displays=%lu\n",(unsigned long)NSScreen.screens.count);
        CHECK(active.question.stringValue.length == 0 && active.send.enabled);
        active.question.stringValue = @"猫🐾";
        [active.send performClick:nil];
        CHECK(submissions == 1 && [sent isEqualToString:@"猫🐾"] && !active.send.enabled);
        [active submit];
        CHECK(submissions == 1);
        uint64_t old = token;
        [active clear];
        guild_panel_deliver(old,"<article>stale</article>","invalid");
        CHECK(active.result == nil && active.question.stringValue.length == 0);
        active.question.stringValue = @"fixture";
        [active submit];
        NSString *html = @"<article>猫🐾</article><div id='suggestions'><template shadowrootmode='open'>"
                           "<a href='https://www.google.com/search?q=test'>猫を検索</a></template></div>";
        if (!controlsOnly) {
            guild_panel_deliver(token,html.UTF8String,"invalid");
            for (int i=0;i<200 && active.result && active.result.hidden;i++) pump();
            CHECK(active.result && !active.result.hidden && !active.result.configuration.websiteDataStore.persistent);
            CHECK(!active.result.configuration.defaultWebpagePreferences.allowsContentJavaScript);
            CHECK(parent.attachedSheet == active.sheet && NSScreen.screens.count);
        }
        allowed = false;
        guild_panel_recheck();
        CHECK(!active && releases == 1);
        guild_panel_deliver(token,html.UTF8String,"invalid");
        CHECK(!active);
        for (int i=0;i<8;i++) pump();
        CHECK(guild_panel_open((__bridge void *)parent,(void *)1,"scope",labels.UTF8String));
        CHECK(!active.send.enabled && active.question.stringValue.length == 0);
        [active submit];
        CHECK(submissions == 2);
        guild_panel_close("scope");
        CHECK(!active && releases == 2);
        puts("PASS AppKit controls, reset, close, stale response, permission revocation");
        if (!controlsOnly) puts("PASS attached sheet and WebKit chips");
        return 0;
    }
}

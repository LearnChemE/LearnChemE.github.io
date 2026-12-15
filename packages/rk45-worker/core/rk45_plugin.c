/* rk45_plugin.c - resolve rk45_model_rhs from a side module (tier 2 plug-in).
 * The JS runtime first loads the side module asynchronously
 * (loadDynamicLibrary with loadAsync), then calls this to get the pointer. */
#include <dlfcn.h>
#include <emscripten/emscripten.h>
#include "rk45.h"

EMSCRIPTEN_KEEPALIVE rk45_rhs rk45_plugin_resolve(const char* path) {
    void* h = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    if (!h) return 0;
    return (rk45_rhs)dlsym(h, "rk45_model_rhs");
}

EMSCRIPTEN_KEEPALIVE const char* rk45_plugin_error(void) {
    const char* e = dlerror();
    return e ? e : "";
}

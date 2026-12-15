# rk45-worker build. Requires emsdk (emcc) for wasm targets, gcc for native tests.
EMCC     ?= emcc
CC       ?= gcc
NODE     ?= $(shell command -v node)
OUT      := dist
CORE_SRC := core/rk45.c
INC      := -Iinclude -Icore
WASM_OPT := -O3 -msimd128 -fno-exceptions

RK45_API := _rk45_create,_rk45_destroy,_rk45_dim,_rk45_set_tol,_rk45_set_atol_vec,_rk45_set_step,\
_rk45_set_safety,_rk45_set_max_steps,_rk45_begin,_rk45_advance,_rk45_solve,_rk45_t_current,\
_rk45_y_current,_rk45_h_current,_rk45_n_out,_rk45_nfev,_rk45_naccept,_rk45_nreject,_malloc,_free
# libm (+ mem*) exported from the core so plug-in side modules can link against it
LIBM     := _exp,_log,_pow,_sin,_cos,_tan,_asin,_acos,_atan,_atan2,_sinh,_cosh,_tanh,_asinh,_acosh,\
_atanh,_exp2,_expm1,_log10,_log2,_log1p,_cbrt,_hypot,_fmod,_erf,_erfc,_tgamma,_lgamma,_round,\
_ldexp,_frexp,_memcpy,_memset,_memmove

sp := $(subst ,, )
RK45_API := $(subst $(sp),,$(RK45_API))
LIBM := $(subst $(sp),,$(LIBM))

COMMON_LINK := -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
               -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=1 -sASSERTIONS=0 -sINCOMING_MODULE_JS_API=[locateFile,wasmBinary,instantiateWasm,print,printErr]

.PHONY: all wasm core test test-native test-wasm test-browser bench examples clean
all: wasm

wasm: core
core: $(OUT)/rk45-core.mjs

# Prebuilt core: JS-RHS bridge + plug-in (side module) loader
$(OUT)/rk45-core.mjs: $(CORE_SRC) core/rk45_js_bridge.c core/rk45_plugin.c core/rk45_js_lib.js core/*.h include/*.h
	@mkdir -p $(OUT)
	$(EMCC) $(WASM_OPT) $(INC) $(CORE_SRC) core/rk45_js_bridge.c core/rk45_plugin.c -o $@ \
	  $(COMMON_LINK) -sMAIN_MODULE=2 -sEXPORT_NAME=createRK45Core \
	  --js-library core/rk45_js_lib.js \
	  -sEXPORTED_FUNCTIONS=$(RK45_API),_rk45_js_bridge_ptr,_rk45_plugin_resolve,_rk45_plugin_error,$(LIBM) \
	  -sEXPORTED_RUNTIME_METHODS=HEAPF64,HEAPU8,FS,loadDynamicLibrary,UTF8ToString,stringToNewUTF8

test: test-native test-wasm

test-native:
	@mkdir -p $(OUT)/native
	$(CC) -O2 -Wall -Wextra -std=c99 $(INC) $(CORE_SRC) test/native/test_rk45.c -lm -o $(OUT)/native/test_rk45
	$(CC) -O2 -Wall -Wextra -std=c99 $(INC) $(CORE_SRC) core/rk45_linked.c test/native/test_linked.c -lm -o $(OUT)/native/test_linked
	$(OUT)/native/test_rk45
	$(OUT)/native/test_linked

test-wasm: wasm examples
	$(NODE) --test "test/**/*.test.mjs"

test-browser: wasm examples
	$(NODE) test/browser-smoke.mjs

bench: wasm
	$(NODE) bin/rk45-build.mjs bench/chain.c -o bench/build/chain-linked.mjs
	$(NODE) bin/rk45-build.mjs --plugin bench/chain.c -o bench/build/chain-plugin.wasm
	$(NODE) bench/bench.mjs

examples: wasm
	$(NODE) bin/rk45-build.mjs examples/lorenz/lorenz.c -o examples/lorenz/build/lorenz-linked.mjs
	$(NODE) bin/rk45-build.mjs --plugin examples/lorenz/lorenz.c -o examples/lorenz/build/lorenz-plugin.wasm
	$(NODE) bin/rk45-build.mjs examples/pfr/pfr.c -o examples/pfr/build/pfr-linked.mjs
	$(NODE) bin/rk45-build.mjs --plugin examples/pfr/pfr.c -o examples/pfr/build/pfr-plugin.wasm

clean:
	rm -rf $(OUT) examples/*/build bench/build

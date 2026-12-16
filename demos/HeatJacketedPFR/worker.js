// worker.js
import createJacketedPFRModule from "./wasm/calcs.js";

// Load the Emscripten-generated JS glue code as an ES module.
createJacketedPFRModule().then((module) => {

// Notify the main thread that the worker is ready
const { CoCurrentCalc, CounterCurrentCalc } = module;
postMessage({ type: 'READY' });

// Physical constants live in wasm/calcs.h
const Vmax = 5.0;       // m^3, reactor volume span (must match index.html)

// Listen for commands from the main thread
self.onmessage = (event) => {
    const { type, payload } = event.data;

    if (type === 'SOLVE') {

        let calc = null;
        try {
            // Perform the calculation using the provided payload
            calc = payload.counter
                ? new CounterCurrentCalc(payload.r, payload.dH, payload.TTAin, Vmax, 401)
                : new CoCurrentCalc(payload.r, payload.dH, payload.TTAin, 0.0, Vmax, 401);
            calc.solve();
            if (!calc.converged()) {
                postMessage({ type: 'ERROR', payload: { message: 'no converged solution' } });
                return; // finally still frees calc
            }

            // The views point into WASM memory owned by calc, so copy them before calc.delete()
            const result = {
                Vs: calc.getTEval().slice(),        // reactor volume (m^3)
                Tas: calc.getResultView(0).slice(), // heat transfer fluid temperature (K)
                Xs: calc.getResultView(1).slice(),  // conversion
                Ts: calc.getResultView(2).slice()   // reactor temperature (K)
            };

            // Send the result back to the main UI thread
            postMessage({ 
                type: 'RESULT', 
                payload: result 
            });
        } catch (error) {
            console.error(`[WORKER] Error during calculation:`, error);
            postMessage({
                type: 'ERROR',
                payload: { message: error.message }
            });
        } finally {
            // Free the C++ object (results, grid, solver) even if solve() threw
            if (calc) calc.delete();
        }
    }
};

});

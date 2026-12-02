import './App.css'
import { AppContextProvider } from './components/Context';
import { RunInProgress } from './globals';
import { HamburgerMenu } from './components/Hamburger/Hamburger';

import worksheet from "./assets/worksheet.pdf";
import { AboutText, DirectionsText } from './components/Modal/modals';
import { SVGCanvas } from './components/SVGCanvas/SVGCanvas';
import Defs from './components/Defs';
import { AnimationTimer, EasedAnimation, easeInOutQuad, injectDuration, resetSignal } from './globals';
import { createMemo, createSignal, createStore } from 'solid-js';
import { GCFront } from './components/GCFront/GCFront';
import { InjForm, type InjectionData } from './components/InjForm/InjForm';
import { ResultsList, type ResultEntry, type ResultStatus } from './components/ResultsList/ResultsList';
import { Syringe } from './components/Syringe/Syringe';
import { ReactionGraphic } from './components/ReactionGraphic/ReactionGraphic';

function App() {
  const [results, setResults] = createStore<{ entries: ResultEntry[] }>({ entries: [] });
  let nextResultId = 0;
  const toggleResult = (id: number) => setResults(s => {
    const entry = s.entries.find(e => e.id === id);
    if (entry) entry.expanded = !entry.expanded;
  });
  const setResultStatus = (id: number, status: ResultStatus) => setResults(s => {
    const entry = s.entries.find(e => e.id === id);
    if (entry) entry.status = status;
  });
  const stopResult = (id: number) => results.entries.find(e => e.id === id)?.run.stop();
  const runActive = createMemo(() => results.entries.some(e => e.status === "running"));

  const [injReady, setInjReady] = createSignal(false);
  const [syringeFill, setSyringeFill] = createSignal(0); 
  const injectionTimer = new EasedAnimation(easeInOutQuad, injectDuration);
  injectionTimer.subscribe((_, t) => {
    setSyringeFill(1 - t);
  });

  const [injecting, setInjecting] = createSignal(false);
  const inject = () => {
    const latest = results.entries.at(-1);
    if (latest) {
      setResultStatus(latest.id, "running");
      latest.run.timer.play();
    }
    setInjecting(true);
    injectionTimer.play();
    setInjReady(false);
  }
  injectionTimer.onFinish(() => setInjecting(false));

  const [prepTimer, setPrepTimer] = createSignal<AnimationTimer | null>(null);
  const [prepProgress, setPrepProgress] = createSignal(0);
  const prepping = createMemo(() => prepTimer() !== null);
  const endPrepping = (inj: InjectionData) => {
    const id = nextResultId++;
    const run = new RunInProgress(inj);
    // When the run finishes (or is stopped), record it and let the user prepare the next sample
    run.onEnd(reason => {
      setResultStatus(id, reason);
      setPrepProgress(0);
    });
    setResults(s => {
      s.entries.forEach(e => { e.expanded = false; });
      s.entries.push({ id, run, expanded: true, status: "ready" });
    });
    setPrepTimer(null);
    setInjReady(true);
    setSyringeFill(1);
    injectionTimer.reset();
  }
  const startPrepping = (inj: InjectionData) => {
    console.log("prepping")
    const duration = 1; // getDuration()
    const timer = new EasedAnimation(a=>a, duration);
    timer.onFinish(() => endPrepping(inj));
    timer.subscribe((_, t) => setPrepProgress(t));
    setPrepTimer(timer);
    timer.play();
  }
  const resetInjection = () => {
    prepTimer()?.reset();
    setPrepTimer(null);
    setInjReady(false);
    setSyringeFill(0);
  }

  const ctxDescriptor = {};

  // On reset
  resetSignal.init();
  // const reset = () => {
  //   resetSignal.emit();
  //   injectionTimer.reset();
  //   prepTimer()?.reset();
  //   setPrepTimer(null);
  //   setPrepProgress(0);
  //   setInjReady(false);
  //   setInjecting(false);
  // };

  return (
<>

<AppContextProvider descriptor={ctxDescriptor}>
  <div class="canvas-container">
    {/* Hamburger */}
    <HamburgerMenu left={0} top={0} path={worksheet} downloadName="gcWorksheet.pdf" Directions={DirectionsText} About={AboutText} />

    <div class="sim-wrapper">
      {/* Graphics canvas */}
      <SVGCanvas width={203} height={186} defs={Defs}>
        <GCFront injReady={injReady} onInject={inject} injTimer={injectionTimer} />
        <Syringe fill={syringeFill} />
        
        <g opacity={prepProgress() < 1 ? 1 : 0} style={{ transition: "opacity 0.5s" }}>
          <ReactionGraphic />
        </g>
      </SVGCanvas>
      <InjForm prepBtnDisabled={() => prepping() || injecting() || runActive()} startPrepping={startPrepping} prepProgress={prepProgress} resetInjection={resetInjection} />
      <ResultsList entries={results.entries} onToggle={toggleResult} onStop={stopResult} />
    </div>

  </div>
</AppContextProvider>

</>
  );
}

export default App

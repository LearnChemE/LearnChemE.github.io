import './App.css'
import { AppContextProvider } from './components/Context';
import { HamburgerMenu } from './components/Hamburger/Hamburger';

import worksheet from "./assets/worksheet.pdf";
import { AboutText, DirectionsText } from './components/Modal/modals';
import { ControlButton } from './components/ControlButton/ControlButton';
import { SVGCanvas } from './components/SVGCanvas/SVGCanvas';
import Defs from './components/Defs';
import { AnimationSequence, createForceMemo, Fluids, resetSignal, transitionDescriptors, type MenuFluidType } from './globals';
import { Cylindrical } from './components/Cylindrical/Cylindrical';
import { Fade } from './components/Fade/Fade';
import { Arm, armRotation } from './components/Arm/Arm';
import { ControlPanel } from './components/ControlPanel/ControlPanel';
import { createSignal, Match, Switch } from 'solid-js';
import { Streamlines } from './components/Streamlines/Streamlines';
import { SelectList } from './components/SelectList/SelectList';
import { MagnifierProvider } from './components/Magnifier/MagnifierContext';
import { MagnifierLens } from './components/Magnifier/MagnifierLens';
import { ExtraLabels } from './components/ExtraLabels/ExtraLabels';
import { Ruler } from './components/Ruler/Ruler';

function App() {
  const [rpm, setRpm] = createSignal(0);
  const [showStream, setShowStream] = createSignal(false);
  const [aniDone, setAniDone] = createSignal(false);
  const [started, setStarted] = createSignal(false);
  const [fluid, setFluid] = createSignal<MenuFluidType>(Fluids[0]);
  const [rulerOn, setRulerOn] = createSignal(false);
  const { force, velocityRatio, critRadius } = createForceMemo(rpm, fluid);

  // Top-bar layout (px): buttons are 50 wide with an even 65 px pitch
  const BUTTON_PITCH = 65;
  const playLeft = 25 + BUTTON_PITCH;
  // The ruler button hides behind play/reset until the simulation starts, then slides out
  const rulerLeft = () => started() ? playLeft + BUTTON_PITCH : playLeft;
  const selectLeft = () => rulerLeft() + BUTTON_PITCH;

  const ctxDescriptor = {};

  // On reset
  resetSignal.init();
  const reset = () => {
    resetSignal.emit();
    transitionTimer.reset();

    // Signals
    setStarted(false);
    setAniDone(false);
    setShowStream(false);
    setRulerOn(false);
    setRpm(0);
  };

  // Transition animation
  const transitionTimer = new AnimationSequence(transitionDescriptors);
  const start = () => {
    setStarted(true);
    transitionTimer.play();
  }

  transitionTimer.getSegment("rotate").onFinish(() => {
    setShowStream(true);
  });
  transitionTimer.getSegment("fade-in").onFinish(() => {
    setAniDone(true);
  });

  return (
<>

<AppContextProvider descriptor={ctxDescriptor}>
  <div class="canvas-container">
    {/* Hamburger */}
    <HamburgerMenu path={worksheet} downloadName="glucoseAnalyzerWorksheet.pdf" Directions={DirectionsText} About={AboutText} />
    {/* Rendered before play/reset so that button covers it while hidden */}
    <ControlButton icon="fa-solid fa-ruler" label={() => rulerOn() ? "hide ruler" : "show ruler"} left={rulerLeft}
      onClick={() => setRulerOn(on => !on)} active={rulerOn} />
    <Switch>
      <Match when={!started()}>
        <ControlButton icon="fa-solid fa-play" label="play" left={playLeft} onClick={start} active={() => true} activeColor='#3d9c3b' />
      </Match>
      <Match when={true}>
        <ControlButton icon="fa-solid fa-arrows-rotate" label="reset" left={playLeft} onClick={reset} active={() => true} activeColor='#FF3B3B' />
      </Match>
    </Switch>
    <SelectList key="fluid-select" label="fluid selection:" options={Fluids} selected={fluid} setSelected={setFluid} disabled={started} left={selectLeft} />

    <MagnifierProvider>
      <SVGCanvas width={160} height={190} defs={Defs}>
        
        <Arm transition={transitionTimer} force={force} scaleMax={() => fluid().scaleMax} showRadiusLabel={() => !rulerOn()} />
        <Cylindrical transition={transitionTimer} fillColor={() => (fluid() as MenuFluidType).color} />
        <Fade transition={transitionTimer} />
        <ControlPanel transition={transitionTimer} disabled={() => !aniDone()} rpm={rpm} setRpm={setRpm} />
        <Streamlines rate={rpm} showing={showStream} velocityRatio={velocityRatio} critRadius={critRadius} />

        <ExtraLabels transition={transitionTimer} showRadii={() => !(rulerOn())} />
        {/* Only once the top-down view is in place, since the ruler is drawn for that view */}
        <Ruler showing={() => rulerOn() && aniDone()} rotation={() => armRotation(force(), fluid().scaleMax)} />
        
      </SVGCanvas>

      <MagnifierLens />
    </MagnifierProvider>

  </div>
</AppContextProvider>

</>
  );
}

export default App

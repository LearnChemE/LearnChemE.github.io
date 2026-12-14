import './App.css'
import { SimStateProvider } from './state';
import { HamburgerMenu } from './components/Hamburger/Hamburger';

import worksheet from "./assets/worksheet.pdf";
import { AboutText, DirectionsText } from './components/Modal/modals';
import { SVGCanvas } from './components/SVGCanvas/SVGCanvas';
import Defs from './components/Defs';
import { resetSignal } from './globals';
import { GCFront } from './components/GCFront/GCFront';
import { InjForm } from './components/InjForm/InjForm';
import { ResultsList } from './components/ResultsList/ResultsList';
import { SpeedBar } from './components/SpeedBar/SpeedBar';
import { Syringe } from './components/Syringe/Syringe';
import { ReactionGraphic } from './components/ReactionGraphic/ReactionGraphic';

function App() {
  // On reset
  resetSignal.init();

  return (
<>

<SimStateProvider>
  <div class="canvas-container">
    {/* Hamburger */}
    <HamburgerMenu left={0} top={0} path={worksheet} downloadName="gcWorksheet.pdf" Directions={DirectionsText} About={AboutText} />


    <div class="sim-wrapper">
      <div></div>
      <SpeedBar />
      {/* Graphics canvas */}
      <SVGCanvas width={203} height={186} defs={Defs}>
        <GCFront />
        <Syringe />
        <ReactionGraphic />
      </SVGCanvas>
      <InjForm />
      <ResultsList />
    </div>

  </div>
</SimStateProvider>

</>
  );
}

export default App

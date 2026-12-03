import { Show, type Component } from "solid-js";
import { Slider } from "../Slider/Slider";
import "./InjForm.css";
import { injConcStep, maxInjConc, maxInjection, maxTemp, minInjConc, minInjection, minTemp } from "../../globals";
import { useSamplePrep, useSim, type SimMode } from "../../state";

const prepLabels: Record<SimMode, string> = {
    idle: "prepare sample",
    prepping: "prepping...",
    ready: "ready to inject",
    injecting: "injecting...",
    running: "running...",
};

export const InjForm: Component = () => {
    const prep = useSamplePrep();
    const sim = useSim();

    const prepared = () => !sim.showReaction();

    return (<>
      <div class="inj-form">
        <h5>sample settings</h5>


        <h5>reactant concentrations</h5>
        <Slider value={prep.achoo.get}   setValue={prep.achoo.set}   min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='acetic acid concentration' />
        <Slider value={prep.etOH.get}   setValue={prep.etOH.set}   min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='ethanol concentration' />
        <Slider value={prep.ethAc.get}   setValue={prep.ethAc.set}   min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='ethyl acetate concentration' />
        <Slider value={prep.inert.get}  setValue={prep.inert.set}  min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='inert standard concentration' />

        <h5>preparation settings</h5>
        <Slider value={prep.rxnTime.get} setValue={prep.rxnTime.set} min={0} max={300} step={5}         unit='s' label='reaction time' />
        <Slider value={prep.injVol.get} setValue={prep.injVol.set} min={minInjection} max={maxInjection} step={0.1}         unit='uL' label='target injection volume' />
        <Slider value={prep.ovenTemp.get}  setValue={prep.ovenTemp.set}  min={minTemp}   max={maxTemp}   step={injConcStep} unit='&nbsp;°C'  label='oven temperature' fixed={0} />

        <div class="inj-form-btns">
          <button
            class={`prep-btn${prepared() ? " prep-btn-complete" : ""}${sim.canReset() ? "" : " prep-btn-double"}`}
            disabled={!sim.canPrepare()}
            onClick={sim.prepare}
          >
            <span
              class="prep-progress-fill"
              aria-hidden="true"
              style={{ width: `${sim.prepProgress() * 100}%` }}
            />
            <span class="prep-btn-label">
              {prepLabels[sim.mode()]}
            </span>
          </button>
          <Show when={sim.canReset()}>
            <button class="reset-btn" onClick={sim.reset}>reset</button>
          </Show>
        </div>
      </div>
    </>);
}

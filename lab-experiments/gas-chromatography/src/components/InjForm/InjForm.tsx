import { createSignal, Show, type Accessor, type Component } from "solid-js";
import { Slider } from "../Slider/Slider";
import "./InjForm.css";
import { injConcStep, maxInjConc, maxInjection, maxTemp, minInjConc, minInjection, minTemp } from "../../globals";

export type InjectionData = {
  vol: number;
  etOH: number;
  achoo: number;
  ethAc: number;
  inert: number;
  ovenTemp: number;
};

type InjFormProps = {
    prepBtnDisabled: Accessor<boolean>;
    startPrepping: (info: InjectionData) => void;
    prepProgress: Accessor<number>;
    resetInjection: () => void;
};

export const InjForm: Component<InjFormProps> = (props) => {
    const [injVol, setInjVol] = createSignal(1);
    const [etOH,  setEtOH]  = createSignal(1);
    const [achoo, setAchoo] = createSignal(2);
    const [ethAc, setEthAc] = createSignal(1);
    const [inert, setInert] = createSignal(0);
    const [temp, setTemp] = createSignal(100);

    // const components = Object.keys(ComponentData).map(key => ({ key, label: key }));
    // const [selectedComponent, setSelectedComponent] = createSignal(components.find(c => c.key === "Water")!);

    const prepare = () => {
      props.startPrepping({
        vol: injVol(),
        etOH: etOH(),
        achoo: achoo(),
        ethAc: ethAc(),
        inert: inert(),
        ovenTemp: temp()
      });
    }

    const reset = () => {
      props.resetInjection();
    }

    return (<>
      <div class="inj-form">
        <h5>sample settings</h5> 
        {/* <SelectList key="component" label="Component" selected={selectedComponent} setSelected={setSelectedComponent} /> */}

        <Slider value={injVol} setValue={setInjVol} min={minInjection} max={maxInjection} step={0.1}         unit='uL' label='target injection volume' />
        <Slider value={etOH}   setValue={setEtOH}   min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='ethanol concentration' />
        <Slider value={achoo}   setValue={setAchoo}   min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='acetic acid concentration' />
        <Slider value={ethAc}   setValue={setEthAc}   min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='ethyl acetate concentration' />
        <Slider value={inert}  setValue={setInert}  min={minInjConc}   max={maxInjConc}   step={injConcStep} unit='M'  label='inert standard concentration' />
        {/* Temperature */}
        <Slider value={temp}  setValue={setTemp}  min={minTemp}   max={maxTemp}   step={injConcStep} unit='&nbsp;°C'  label='oven temperature' fixed={0} />

        <div class="inj-form-btns">
          <button
            class={`prep-btn${props.prepProgress() === 1 ? " prep-btn-complete" : props.prepProgress() === 0 ? " prep-btn-double" : ""}`}
            disabled={props.prepBtnDisabled() || props.prepProgress() === 1}
            onClick={prepare}
          >
            <span
              class="prep-progress-fill"
              aria-hidden="true"
              style={{ width: `${props.prepProgress() * 100}%` }}
            />
            <span class="prep-btn-label">
              {props.prepProgress() === 1
                ? "ready to inject"
                : props.prepProgress() > 0
                  ? "prepping..."
                  : "prepare sample"}
            </span>
          </button>
          <Show when={props.prepProgress() > 0}>
            <button class="reset-btn" onClick={reset}>reset</button>
          </Show>
        </div>
      </div>
    </>);
}
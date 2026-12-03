import type { Component } from "solid-js";
import { Slider } from "../Slider/Slider";
import "./SpeedBar.css";
import { maxSpeed, minSpeed, speedStep } from "../../globals";
import { useResults } from "../../state";

export const SpeedBar: Component = () => {
    const results = useResults();

    return (
        <div class="speed-bar">
            <Slider value={results.speed.get} setValue={results.speed.set} min={minSpeed} max={maxSpeed} step={speedStep} unit="&times;" label="run speed" fixed={0} />
        </div>
    );
};

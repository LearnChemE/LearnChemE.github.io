import { createSignal, For, type Accessor, type Component } from "solid-js";
import "./ResultsList.css";
import type { RunInProgress } from "../../globals";
import { Chart } from "../Chart/Chart";

type ResultsListProps = {
    results: Accessor<Array<RunInProgress>>
};

export const ResultsList: Component<ResultsListProps> = (props) => {
    return (<div id="results-wrapper">
        <For each={props.results()} fallback={<div class="empty-results"><span>No results available.</span></div>}>
            {(res, index) => {
            const [expanded, setExpanded] = createSignal(true);
            const panelId = `result-panel-${index()}`;

            return (<div class="result-box">
                <div class="result-card-header">
                    <h2>Result {index() + 1}</h2>
                    <button
                        class="result-toggle"
                        type="button"
                        aria-label={`${expanded() ? "Collapse" : "Expand"} result ${index() + 1}`}
                        aria-expanded={expanded() ? "true" : "false"}
                        aria-controls={panelId}
                        onClick={() => { setExpanded(!expanded()); }}
                    >
                        <span class="result-toggle-icon" aria-hidden="true" />
                    </button>
                </div>
                <div id={panelId} class="result-content" hidden={!expanded()}>
                    <Chart
                        results={res.getResults()}
                        timer={res.timer}
                        duration={res.duration}
                    />
                    <p class="result-description">
                        Detector responses are plotted against run time. The chromatogram updates as samples are collected.
                    </p>
                </div>
            </div>);
        }}</For>
    </div>);
}
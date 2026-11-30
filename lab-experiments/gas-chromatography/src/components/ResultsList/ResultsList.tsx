import { For, Show, type Component } from "solid-js";
import "./ResultsList.css";
import type { RunEndReason, RunInProgress } from "../../globals";
import { Chart } from "../Chart/Chart";

/** ready: prepared but not injected; running: collecting data; complete/stopped: finished. */
export type ResultStatus = "ready" | "running" | RunEndReason;

export type ResultEntry = {
    id: number;
    run: RunInProgress;
    expanded: boolean;
    status: ResultStatus;
};

type ResultsListProps = {
    entries: ResultEntry[];
    onToggle: (id: number) => void;
    onStop: (id: number) => void;
};

export const ResultsList: Component<ResultsListProps> = (props) => {
    return (<div id="results-wrapper">
        <For each={props.entries} fallback={<div class="empty-results"><span>No results available.</span></div>}>
            {(entry, index) => {
            const panelId = () => `result-panel-${entry.id}`;

            return (<div class="result-box">
                <div class="result-card-header">
                    <h2>
                        Result {index() + 1}
                            <span class="result-status">&nbsp;{`(${entry.status})`}</span>
                    </h2>
                    <Show when={entry.status === "running"}>
                        <button
                            class="result-stop"
                            type="button"
                            aria-label={`Stop result ${index() + 1}`}
                            onClick={() => props.onStop(entry.id)}
                        >
                            stop
                        </button>
                    </Show>
                    <button
                        class="result-toggle"
                        type="button"
                        aria-label={`${entry.expanded ? "Collapse" : "Expand"} result ${index() + 1}`}
                        aria-expanded={entry.expanded ? "true" : "false"}
                        aria-controls={panelId()}
                        onClick={() => props.onToggle(entry.id)}
                    >
                        <span class="result-toggle-icon" aria-hidden="true" />
                    </button>
                </div>
                <div id={panelId()} class="result-content" hidden={!entry.expanded}>
                    <Chart run={entry.run} />
                    <p class="result-description">
                        Detector responses are plotted against run time. The chromatogram updates as samples are collected.
                    </p>
                </div>
            </div>);
        }}</For>
    </div>);
}

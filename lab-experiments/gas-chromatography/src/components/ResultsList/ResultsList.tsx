import { createSignal, For, Show, type Component } from "solid-js";
import "./ResultsList.css";
import { Chart } from "../Chart/Chart";
import { useResults } from "../../state";

export const ResultsList: Component = () => {
    const results = useResults();

    return (<div id="results-wrapper">
        <For each={results.entries}fallback={<div class="empty-results"><span>No results available.</span></div>}>
            {(entry, index) => {
            const panelId = () => `result-panel-${entry.id}`;
            const title = () => entry.name || `Result ${index() + 1}`;
            const [editing, setEditing] = createSignal(false);
            // Enter or blur saves; Escape cancels (flagged so the blur that follows doesn't save)
            let cancelled = false;
            const finishEdit = (value: string) => {
                if (!cancelled) results.rename(entry.id, value);
                cancelled = false;
                setEditing(false);
            };

            return (<div class="result-box">
                <div class="result-card-header">
                    <Show
                        when={editing()}
                        fallback={<h2>
                            <button
                                class="result-rename"
                                type="button"
                                aria-label={`Rename ${title()}`}
                                title="Rename"
                                onClick={() => setEditing(true)}
                            >
                                ✎
                            </button>
                            {title()}
                        </h2>}
                    >
                        <input
                            class="result-name-input"
                            type="text"
                            value={entry.name}
                            placeholder={`Result ${index() + 1}`}
                            aria-label="Result name"
                            ref={(el) => queueMicrotask(() => { el.focus(); el.select(); })}
                            onBlur={(e) => finishEdit(e.currentTarget.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") e.currentTarget.blur();
                                else if (e.key === "Escape") { cancelled = true; e.currentTarget.blur(); }
                            }}
                        />
                    </Show>
                    <span class="result-status">&nbsp;{`(${entry.status})`}</span>
                    <Show when={entry.status === "running"}>
                        <button
                            class="result-stop"
                            type="button"
                            aria-label={`Stop ${title()}`}
                            onClick={() => results.stop(entry.id)}
                        >
                            stop
                        </button>
                    </Show>
                    <button
                        class="result-toggle"
                        type="button"
                        aria-label={`${entry.expanded ? "Collapse" : "Expand"} ${title()}`}
                        aria-expanded={entry.expanded ? "true" : "false"}
                        aria-controls={panelId()}
                        onClick={() => results.toggle(entry.id)}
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

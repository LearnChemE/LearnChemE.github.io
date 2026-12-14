import { integrate, sliceData, type Datum, type InteractionMode, type Region } from "compact-graph/solid";
import { createSignal, For, onCleanup, Show, type Component } from "solid-js";
import { copyToClipboard, toTSV, type SheetCell } from "../../globals";
import "./Integration.css";

type IntegrationProps = {
    /** FID data, as plotted. */
    fid: readonly Datum[];
    /** TCD data, as plotted. */
    tcd: readonly Datum[];
    mode: InteractionMode;
    onModeChange: (mode: InteractionMode) => void;
    regions: readonly Region[];
    onRegionsChange: (regions: Region[]) => void;
    /** Peak names, parallel to regions; empty uses the default "Peak N". */
    peakNames: readonly string[];
    onRenamePeak: (index: number, name: string) => void;
    zoomed: boolean;
    onResetZoom: () => void;
};

type PeakResult = { area: number; tMax: number | null };

const modes: readonly { value: InteractionMode; label: string }[] = [
    { value: "hover", label: "Pan" },
    { value: "zoom", label: "Box zoom" },
    { value: "select", label: "Integrate" },
];

/**
 * Area of a peak above the straight baseline drawn between the region's edges
 * (as a GC integrator drops a baseline under a peak), and the time of the
 * largest signal inside the region.
 */
function analyzePeak(data: readonly Datum[], r: Region): PeakResult {
    const runs = sliceData(data, r.x0, r.x1);
    const first = runs[0]?.[0];
    const last = runs[runs.length - 1]?.at(-1);
    if (!first || !last) return { area: 0, tMax: null };

    const base = ((first[1] + last[1]) / 2) * (last[0] - first[0]);
    const area = integrate(data, r.x0, r.x1) - base;

    let tMax: number | null = null;
    let yMax = -Infinity;
    for (const run of runs) {
        for (const [x, y] of run) {
            if (y > yMax) {
                yMax = y;
                tMax = x;
            }
        }
    }
    return { area, tMax };
}

const areaFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });
const fmtArea = (v: number) => areaFormat.format(v);
const fmtTime = (t: number | null) => (t === null ? "–" : t.toFixed(1));

/** Manual peak integration: drag ranges on the chart, read the areas below. */
export const Integration: Component<IntegrationProps> = (props) => {
    const rows = () =>
        props.regions.map((r) => ({
            r,
            fid: analyzePeak(props.fid, r),
            tcd: analyzePeak(props.tcd, r),
        }));
    const fidTotal = () => rows().reduce((sum, row) => sum + row.fid.area, 0);
    const tcdTotal = () => rows().reduce((sum, row) => sum + row.tcd.area, 0);

    /** The table as spreadsheet rows; numbers stay unformatted so they paste as numbers. */
    const sheetRows = (): SheetCell[][] => [
        ["Name", "Start (s)", "End (s)", "FID area", "FID tmax (s)", "TCD area", "TCD tmax (s)"],
        ...rows().map((row, i): SheetCell[] => [
            props.peakNames[i] || `Peak ${i + 1}`,
            +row.r.x0.toFixed(1),
            +row.r.x1.toFixed(1),
            row.fid.area,
            row.fid.tMax === null ? null : +row.fid.tMax.toFixed(1),
            row.tcd.area,
            row.tcd.tMax === null ? null : +row.tcd.tMax.toFixed(1),
        ]),
        ["Total", null, null, fidTotal(), null, tcdTotal(), null],
    ];

    const [copyStatus, setCopyStatus] = createSignal<"idle" | "copied" | "failed">("idle");
    let copyTimer: number | undefined;
    onCleanup(() => window.clearTimeout(copyTimer));
    const copyTable = async () => {
        const ok = await copyToClipboard(toTSV(sheetRows()));
        setCopyStatus(ok ? "copied" : "failed");
        window.clearTimeout(copyTimer);
        copyTimer = window.setTimeout(() => setCopyStatus("idle"), 2000);
    };

    return (<div class="integration">
        <div class="integration-controls">
            <div class="integration-modes" role="radiogroup" aria-label="Chart drag mode">
                <For each={modes}>{(m) => (
                    <button
                        type="button"
                        role="radio"
                        aria-checked={props.mode === m.value ? "true" : "false"}
                        class={{ on: props.mode === m.value }}
                        onClick={() => props.onModeChange(m.value)}
                    >
                        {m.label}
                    </button>
                )}</For>
            </div>
            <button type="button" onClick={props.onResetZoom} disabled={!props.zoomed}>
                Reset zoom
            </button>
            <button type="button" onClick={() => props.onRegionsChange([])} disabled={!props.regions.length}>
                Clear peaks
            </button>
            <button
                type="button"
                onClick={copyTable}
                disabled={!props.regions.length}
                title="Copy the table to paste into a spreadsheet"
            >
                {copyStatus() === "copied" ? "Copied!" : copyStatus() === "failed" ? "Copy failed" : "Copy table"}
            </button>
        </div>
        <p class="integration-hint">
            {props.mode === "select"
                ? "Drag across a peak to integrate it. Click a shaded region to remove it."
                : "Choose Integrate, then drag across peaks on the chart to integrate them."}
        </p>
        <Show when={rows().length}>
            <table class="integration-table">
                <thead>
                    <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Range (s)</th>
                        <th scope="col">FID area</th>
                        <th scope="col">FID t<sub>max</sub> (s)</th>
                        <th scope="col">TCD area</th>
                        <th scope="col">TCD t<sub>max</sub> (s)</th>
                    </tr>
                </thead>
                <tbody>
                    {/* Unkeyed: rows are rebuilt on every data tick, and keyed rows would remount the name inputs */}
                    <For each={rows()} keyed={false}>{(row, i) => (
                        <tr>
                            <td>
                                <input
                                    class="integration-peak-name"
                                    type="text"
                                    value={props.peakNames[i] ?? ""}
                                    placeholder={`Peak ${i + 1}`}
                                    aria-label={`Name of peak ${i + 1}`}
                                    onInput={(e) => props.onRenamePeak(i, e.currentTarget.value)}
                                />
                            </td>
                            <td>{row().r.x0.toFixed(1)} – {row().r.x1.toFixed(1)}</td>
                            <td>{fmtArea(row().fid.area)}</td>
                            <td>{fmtTime(row().fid.tMax)}</td>
                            <td>{fmtArea(row().tcd.area)}</td>
                            <td>{fmtTime(row().tcd.tMax)}</td>
                        </tr>
                    )}</For>
                </tbody>
                <tfoot>
                    <tr>
                        <th scope="row" colspan={2}>Total</th>
                        <td>{fmtArea(fidTotal())}</td>
                        <td />
                        <td>{fmtArea(tcdTotal())}</td>
                        <td />
                    </tr>
                </tfoot>
            </table>
            <p class="integration-hint">
                Areas are in response·s above a straight baseline between each range's edges.
            </p>
        </Show>
    </div>);
};

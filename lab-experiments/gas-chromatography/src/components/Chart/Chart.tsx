import { CompactGraph, type SeriesType } from 'compact-graph/solid';
import { type Component } from "solid-js";
import type { AnimationTimer, RunResults } from "../../globals";
import "./Chart.css";

type ChartProps = {
    results: RunResults;
    timer: AnimationTimer;
    duration: number;
};

export const Chart: Component<ChartProps> = (props) => {
    

    return (<>
        <CompactGraph
            // height={220}
            // labels={months}
            // series={series()}
            // type={type()}
            // smooth={smooth()}
            // legend={legend()}
            // theme={theme()}
            // onHover={(info) => setHover(info ? `${info.label} · ${info.values.map((v) => v.value).join(' / ')}` : '')}
        />
    </>);
};
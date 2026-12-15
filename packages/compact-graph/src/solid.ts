import { createEffect, onCleanup, untrack, type Component } from 'solid-js';
import { Graph } from './graph.js';
import type { GraphOptions } from './types.js';

export { integrate, sliceData } from './analysis.js';
export type { Graph } from './graph.js';
export type {
  AnimateSpeeds,
  AxisTitle,
  Corner,
  Datum,
  GraphOptions,
  GraphTheme,
  HoverInfo,
  InteractionMode,
  Region,
  Series,
  SeriesType,
  TwinAxis,
  ZoomRange,
} from './types.js';

export interface CompactGraphProps extends GraphOptions {
  class?: string | undefined;
  style?: string | undefined;
  /** Accessible name; defaults to a list of the series names. */
  'aria-label'?: string | undefined;
  /** Receives the underlying Graph instance once it exists. */
  ref?: ((graph: Graph) => void) | undefined;
}

// Every option the core accepts. Reading each one inside the effect is what
// makes the wrapper track it.
const KEYS = [
  'series', 'labels', 'type', 'min', 'max', 'twinx', 'xTitle', 'yTitle', 'y2Title', 'xMin', 'xMax', 'xType', 'formatX', 'formatXHover', 'animate',
  'ticks', 'smooth', 'dots', 'grid', 'axes', 'legend', 'tooltip', 'padding', 'width', 'height',
  'pixelRatio', 'theme', 'format', 'onHover', 'zoomControls', 'mode', 'selections', 'multiSelect',
  'selectionStyle', 'onSelect', 'onZoom', 'onModeChange',
] as const satisfies readonly (keyof GraphOptions)[];

function pick(props: CompactGraphProps): GraphOptions {
  const out: Record<string, unknown> = {};
  for (const key of KEYS) out[key] = props[key];
  return out as GraphOptions;
}

/**
 * Solid wrapper around the vanilla Graph. It only creates the canvas, forwards
 * props to `graph.update()`, and destroys the graph on cleanup.
 *
 * Pass new arrays to `series`/`labels` to redraw; in-place mutation of a
 * store's nested values is not tracked.
 */
export const CompactGraph: Component<CompactGraphProps> = (props) => {
  const canvas = document.createElement('canvas');
  if (props['aria-label']) canvas.setAttribute('aria-label', props['aria-label']);
  // Initial options are a one-off read; the effect below tracks later changes.
  const graph = new Graph(canvas, untrack(() => pick(props)));

  createEffect(
    () => pick(props),
    (options) => {
      graph.update(options);
    },
    { defer: true },
  );
  createEffect(
    () => [props.class, props.style] as const,
    ([cls, style]) => {
      canvas.className = cls ?? '';
      if (style != null) canvas.style.cssText = style;
      graph.schedule();
    },
  );
  onCleanup(() => graph.destroy());
  props.ref?.(graph);
  return canvas;
};

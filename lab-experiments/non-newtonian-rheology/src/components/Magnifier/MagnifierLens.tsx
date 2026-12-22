import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { useMagnifier } from "./MagnifierContext";

// MagnifierLens component
interface MagnifierLensProps {
  /** Smallest lens diameter (px), and the size at which an emitter's scale applies as given */
  minSize?: number;
  /** Largest lens diameter (px) */
  maxSize?: number;
  /** Lens diameter as a fraction of the viewport's shorter side */
  viewportFraction?: number;
}

const CURSOR_OFFSET = 20; // gap between the cursor and the lens (px)

export function MagnifierLens(props: MagnifierLensProps) {
  const minSize = props.minSize ?? 150;
  const maxSize = props.maxSize ?? 400;
  const viewportFraction = props.viewportFraction ?? 0.35;
  const magnifier = useMagnifier();
  let lensRef: HTMLDivElement | undefined;
  let svgRef:   SVGSVGElement | undefined;

  const [mousePos, setMousePos] = createSignal({ x: 0, y: 0 });
  const [viewport, setViewport] = createSignal({ w: window.innerWidth, h: window.innerHeight });

  onMount(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      setMousePos({ x: e.clientX, y: e.clientY });
    };
    const handleResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('mousemove', handleGlobalMouseMove);
    window.addEventListener('resize', handleResize);
    onCleanup(() => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('resize', handleResize);
    });
  });

  // Grow with the screen, but not as the cursor moves, so the lens doesn't jitter
  const size = () => Math.round(Math.min(maxSize, Math.max(minSize,
    viewportFraction * Math.min(viewport().w, viewport().h))));

  // Same field of view at any size, so a bigger lens magnifies more
  const fieldOfView = () => minSize / magnifier.scale(); // SVG units across

  // Below-right of the cursor, flipped to the other side where it would leave the screen
  const lensLeft = () => {
    const x = mousePos().x;
    const right = x + CURSOR_OFFSET;
    const pos = right + size() > viewport().w ? x - CURSOR_OFFSET - size() : right;
    return Math.max(0, pos);
  };
  const lensTop = () => {
    const y = mousePos().y;
    const below = y + CURSOR_OFFSET;
    const pos = below + size() > viewport().h ? y - CURSOR_OFFSET - size() : below;
    return Math.max(0, pos);
  };

  return (
    <Show when={magnifier.activeKey()}>
      <div
        ref={lensRef}
        style={{
          position: 'fixed',
          left: `${lensLeft()}px`,
          top: `${lensTop()}px`,
          width: `${size()}px`,
          height: `${size()}px`,
          'border-radius': '50%',
          border: '3px solid #333',
          'box-shadow': '0 4px 12px rgba(0,0,0,0.3)',
          overflow: 'hidden',
          'pointer-events': 'none',
          'z-index': 1000,
          background: 'white'
        }}
      >
        <svg
          ref={svgRef}
          style={{
            width: '100%',
            height: '100%',
            'transform-origin': 'top left'
          }}
          viewBox={`${magnifier.lensPosition().x - fieldOfView() / 2} ${magnifier.lensPosition().y - fieldOfView() / 2} ${fieldOfView()} ${fieldOfView()}`}
        >
          <Show when={magnifier.activeKey()}>
            {(() => {
              const emitterRef = magnifier.getEmitterRef(magnifier.activeKey()!);
              
              if (!emitterRef) return null;
              
              const id = emitterRef.id || `emitter-${magnifier.activeKey()}`;
              if (!emitterRef.id) emitterRef.id = id;

              return <use href={`#${id}`} />;
            })()}
          </Show>
        </svg>
      </div>
    </Show>
  );
}

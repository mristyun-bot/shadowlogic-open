import { useEffect, useRef } from "react";

export function LiquidCursorLayer() {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || typeof window === "undefined") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    let frame = 0;
    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 2;
    let currentX = targetX;
    let currentY = targetY;

    const animate = () => {
      currentX += (targetX - currentX) * 0.18;
      currentY += (targetY - currentY) * 0.18;
      layer.style.setProperty("--cursor-x", `${currentX}px`);
      layer.style.setProperty("--cursor-y", `${currentY}px`);
      document.documentElement.style.setProperty("--cursor-x", `${currentX}px`);
      document.documentElement.style.setProperty("--cursor-y", `${currentY}px`);
      layer.parentElement?.style.setProperty("--cursor-x", `${currentX}px`);
      layer.parentElement?.style.setProperty("--cursor-y", `${currentY}px`);
      frame = window.requestAnimationFrame(animate);
    };

    const handlePointerMove = (event: PointerEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
      layer.dataset.active = "true";
    };

    const handlePointerLeave = () => {
      layer.dataset.active = "false";
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerleave", handlePointerLeave);
    frame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, []);

  return (
    <div className="liquidCursorLayer" ref={layerRef} aria-hidden="true">
      <span className="liquidCursorBlob liquidCursorBlobPrimary" />
      <span className="liquidCursorBlob liquidCursorBlobSecondary" />
      <span className="liquidCursorBlob liquidCursorBlobTertiary" />
    </div>
  );
}

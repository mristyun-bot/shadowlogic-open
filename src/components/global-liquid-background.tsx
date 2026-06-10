"use client";

import { useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { LiquidImage } from "@/components/liquid-image/liquid-image";
import { WebglPortal } from "@/components/webgl-portal/webgl-portal";

type LiquidControlValues = {
  intensity: number;
  radius: number;
  expandRate: number;
  decayRate: number;
  maxRipples: number;
  rotationSpeed: number;
  initialOpacity: number;
  displacementDamping: number;
  velocityDamping: number;
  minVelocity: number;
};

const LIQUID_CONTROL_STORAGE_KEY = "shadowlogic-liquid-controls-v2";

const DEFAULT_LIQUID_CONTROLS: LiquidControlValues = {
  intensity: 0.002,
  radius: 30,
  expandRate: 1.5,
  decayRate: 2,
  maxRipples: 12,
  rotationSpeed: 0.1,
  initialOpacity: 0.15,
  displacementDamping: 0.3,
  velocityDamping: 1,
  minVelocity: 2,
};

const LIQUID_CONTROL_FIELDS: Array<{
  key: keyof LiquidControlValues;
  label: string;
  step: number;
}> = [
  { key: "intensity", label: "强度", step: 0.01 },
  { key: "radius", label: "半径", step: 1 },
  { key: "expandRate", label: "扩张速度", step: 0.1 },
  { key: "decayRate", label: "消失速度", step: 0.1 },
  { key: "maxRipples", label: "波纹数量", step: 1 },
  { key: "initialOpacity", label: "初始透明度", step: 0.01 },
  { key: "rotationSpeed", label: "旋转速度", step: 0.01 },
  { key: "displacementDamping", label: "位移阻尼", step: 0.1 },
  { key: "velocityDamping", label: "速度阻尼", step: 0.1 },
  { key: "minVelocity", label: "最小速度", step: 0.001 },
];

export function GlobalLiquidBackground() {
  const [enabled, setEnabled] = useState(false);
  const [controls, setControls] = useState<LiquidControlValues>(DEFAULT_LIQUID_CONTROLS);
  const [showDevControls, setShowDevControls] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [pagingActive, setPagingActive] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hoverQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const sync = () => {
      setEnabled(hoverQuery.matches && !motionQuery.matches);
    };

    sync();
    hoverQuery.addEventListener("change", sync);
    motionQuery.addEventListener("change", sync);
    return () => {
      hoverQuery.removeEventListener("change", sync);
      motionQuery.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || process.env.NODE_ENV === "production") return;

    const host = window.location.hostname;
    const isLocal = host === "127.0.0.1" || host === "localhost";
    const debugEnabled = new URLSearchParams(window.location.search).get("liquid_debug") === "1";
    if (!isLocal || !debugEnabled) return;

    try {
      const stored = window.localStorage.getItem(LIQUID_CONTROL_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<LiquidControlValues>;
        setControls({ ...DEFAULT_LIQUID_CONTROLS, ...parsed });
      }
    } catch {
      window.localStorage.removeItem(LIQUID_CONTROL_STORAGE_KEY);
    }

    setShowDevControls(true);
  }, []);

  useEffect(() => {
    if (!showDevControls || typeof window === "undefined") return;
    window.localStorage.setItem(LIQUID_CONTROL_STORAGE_KEY, JSON.stringify(controls));
  }, [controls, showDevControls]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onPaging = (event: Event) => {
      const customEvent = event as CustomEvent<{ active?: boolean }>;
      setPagingActive(Boolean(customEvent.detail?.active));
    };

    window.addEventListener("shadowlogic:home-paging", onPaging);
    return () => window.removeEventListener("shadowlogic:home-paging", onPaging);
  }, []);

  const updateControl = (key: keyof LiquidControlValues, value: number) => {
    setControls((current) => ({
      ...current,
      [key]: key === "maxRipples" ? Math.max(1, Math.round(value)) : value,
    }));
  };

  const resetControls = () => {
    setControls(DEFAULT_LIQUID_CONTROLS);
  };

  const liquidEnabled = enabled && !pagingActive;

  return (
    <>
      <div
        className="globalLiquidBackground"
        data-paging-active={pagingActive ? "true" : "false"}
        aria-hidden="true"
      >
        <LiquidImage
          alt=""
          className="globalLiquidBackgroundImage"
          decayRate={controls.decayRate}
          draggable={false}
          expandRate={controls.expandRate}
          initialOpacity={controls.initialOpacity}
          intensity={controls.intensity}
          maxRipples={controls.maxRipples}
          minVelocity={controls.minVelocity}
          pointerSource="window"
          radius={controls.radius}
          rotationSpeed={controls.rotationSpeed}
          segments={34}
          src="/brand/shadowlogic-hero-chess.webp"
          velocityDamping={controls.velocityDamping}
          displacementDamping={controls.displacementDamping}
          webglEnabled={liquidEnabled}
        />
        {liquidEnabled ? (
          <Canvas
            className="globalLiquidCanvas"
            orthographic
            camera={{ position: [0, 0, 8], zoom: 1 }}
            dpr={[1, 1.5]}
            gl={{ alpha: true, antialias: true }}
          >
            <WebglPortal />
          </Canvas>
        ) : null}
      </div>

      {showDevControls ? (
        <aside className="liquidDevPanel" aria-label="本地波纹调试器">
          <button
            className="liquidDevPanelToggle"
            type="button"
            onClick={() => setPanelOpen((open) => !open)}
          >
            {panelOpen ? "收起波纹参数" : "展开波纹参数"}
          </button>
          {panelOpen ? (
            <div className="liquidDevPanelBody">
              <div className="liquidDevPanelHeader">
                <strong>本地波纹调试</strong>
                <button type="button" onClick={resetControls}>
                  重置
                </button>
              </div>
              <div className="liquidDevGrid">
                {LIQUID_CONTROL_FIELDS.map((field) => (
                  <label className="liquidDevField" key={field.key}>
                    <span>{field.label}</span>
                    <input
                      type="number"
                      step={field.step}
                      value={controls[field.key]}
                      onChange={(event) => updateControl(field.key, Number(event.target.value))}
                    />
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      ) : null}
    </>
  );
}

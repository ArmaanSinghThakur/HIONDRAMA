"use client";

import React, { useEffect, useRef, useState } from "react";

export default function InteractiveCursor() {
  const dotRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [clicking, setClicking] = useState(false);
  const [hoverMode, setHoverMode] = useState<"default" | "interactive" | "card" | "iframe">("default");
  const [cursorLabel, setCursorLabel] = useState<string>("");

  useEffect(() => {
    // Only activate on fine pointer devices (mouse / trackpad), never touch devices
    const media = window.matchMedia("(pointer: fine)");
    if (!media.matches) return;

    setEnabled(true);
    document.documentElement.classList.add("has-custom-cursor");

    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 2;
    let ringX = targetX;
    let ringY = targetY;
    let rafId = 0;

    const onMouseMove = (e: MouseEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      setVisible(true);

      const el = e.target as HTMLElement | null;
      if (!el) return;

      if (el.tagName === "IFRAME" || el.closest("[data-cursor-hide='true']")) {
        setHoverMode("iframe");
        setCursorLabel("");
        return;
      }

      const cardEl = el.closest("[data-cursor-label]") as HTMLElement | null;
      if (cardEl) {
        setHoverMode("card");
        setCursorLabel(cardEl.getAttribute("data-cursor-label") || "VIEW");
        return;
      }

      const interactiveEl = el.closest("a, button, select, input, [role='button']");
      if (interactiveEl) {
        setHoverMode("interactive");
        setCursorLabel("");
        return;
      }

      setHoverMode("default");
      setCursorLabel("");
    };

    const onMouseDown = () => setClicking(true);
    const onMouseUp = () => setClicking(false);
    const onMouseLeaveDoc = () => setVisible(false);
    const onMouseEnterDoc = () => setVisible(true);

    const renderLoop = () => {
      // Smooth spring interpolation for outer ring & ambient spotlight
      ringX += (targetX - ringX) * 0.18;
      ringY += (targetY - ringY) * 0.18;

      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%)`;
      }
      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
      }
      if (glowRef.current) {
        glowRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
      }

      rafId = window.requestAnimationFrame(renderLoop);
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    document.addEventListener("mouseleave", onMouseLeaveDoc);
    document.addEventListener("mouseenter", onMouseEnterDoc);
    rafId = window.requestAnimationFrame(renderLoop);

    return () => {
      document.documentElement.classList.remove("has-custom-cursor");
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mouseleave", onMouseLeaveDoc);
      document.removeEventListener("mouseenter", onMouseEnterDoc);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  if (!enabled) return null;

  const hidden = !visible || hoverMode === "iframe";

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-[9999] overflow-hidden transition-opacity duration-200 ${
        hidden ? "opacity-0" : "opacity-100"
      }`}
    >
      {/* Subtle Ambient Cinema Rose Spotlight Following Pointer */}
      <div
        ref={glowRef}
        className="fixed left-0 top-0 h-[340px] w-[340px] rounded-full will-change-transform"
        style={{
          background:
            "radial-gradient(circle, rgba(244,63,94,0.09) 0%, rgba(244,63,94,0.03) 40%, transparent 70%)",
        }}
      />

      {/* Spring-Lagged Interactive Ring / Magnetic Drama Pill */}
      <div
        ref={ringRef}
        className="fixed left-0 top-0 flex items-center justify-center will-change-transform"
      >
        <div
          className={`flex items-center justify-center rounded-full transition-all duration-200 ease-out ${
            hoverMode === "card"
              ? "h-14 w-14 border border-rose-400/90 bg-rose-500/90 text-[10px] font-black tracking-wider text-white shadow-[0_0_28px_rgba(244,63,94,0.65)] backdrop-blur-md"
              : hoverMode === "interactive"
              ? `h-11 w-11 border-2 border-rose-400 bg-rose-500/15 shadow-[0_0_20px_rgba(244,63,94,0.35)] ${
                  clicking ? "scale-75" : "scale-100"
                }`
              : `h-8 w-8 border border-white/35 bg-white/[0.03] ${
                  clicking ? "scale-75 border-rose-400" : "scale-100"
                }`
          }`}
        >
          {hoverMode === "card" && <span>{cursorLabel}</span>}
        </div>
      </div>

      {/* Zero-Latency Precision Core Dot */}
      <div
        ref={dotRef}
        className="fixed left-0 top-0 will-change-transform"
      >
        <div
          className={`rounded-full bg-rose-400 shadow-[0_0_10px_#f43f5e] transition-all duration-150 ${
            hoverMode === "card"
              ? "h-0 w-0 opacity-0"
              : clicking
              ? "h-3 w-3 bg-white scale-125"
              : "h-2 w-2 opacity-100"
          }`}
        />
      </div>
    </div>
  );
}
import { type RefObject, useEffect, useEffectEvent } from "react";

export function useOutsideMouseDown(
  containerRef: RefObject<HTMLElement | null>,
  onOutside: () => void,
) {
  const handleMouseDown = useEffectEvent((event: MouseEvent) => {
    const container = containerRef.current;
    if (!(event.target instanceof Node) || !container) return;
    if (!container.contains(event.target)) onOutside();
  });

  useEffect(() => {
    const listener = (event: MouseEvent) => handleMouseDown(event);
    document.addEventListener("mousedown", listener);
    return () => document.removeEventListener("mousedown", listener);
  }, []);
}

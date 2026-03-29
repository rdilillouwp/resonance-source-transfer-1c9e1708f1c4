import { useState, useEffect } from "react";

export function useKeyboardOpen() {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let baselineHeight = vv.height;
    const threshold = 0.75;
    const check = () => {
      if (vv.height > baselineHeight) baselineHeight = vv.height;
      setIsOpen(vv.height < baselineHeight * threshold);
    };
    vv.addEventListener("resize", check);
    vv.addEventListener("scroll", check);
    return () => {
      vv.removeEventListener("resize", check);
      vv.removeEventListener("scroll", check);
    };
  }, []);
  return isOpen;
}

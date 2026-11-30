/** A point on an ellipse around the middle of a table, as CSS percentages. `rx` and `ry` are percent of the table. */
export function onEllipse(angle: number, rx: number, ry: number) {
  return { left: `${50 + rx * Math.cos(angle)}%`, top: `${50 + ry * Math.sin(angle)}%` }
}

/** Where the nth of `count` seats sits, going clockwise from the bottom. */
export function seatAngle(i: number, count: number): number {
  return Math.PI / 2 + (i * 2 * Math.PI) / count
}

/** The green card table. `inset` places the oval in its box, such as "inset-x-[14%] inset-y-[7%]". */
export function Felt({ inset }: { inset: string }) {
  return (
    <div
      aria-hidden
      className={`absolute rounded-[50%] border-[10px] border-felt-edge bg-felt shadow-[inset_0_0_40px_rgba(0,0,0,0.35)] ${inset}`}
    />
  )
}

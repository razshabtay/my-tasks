import { cn } from "./ui";

/**
 * The pill under a row of equal-width choices (7 / 10 days, the tabs of a space): it glides to the chosen one and
 * overshoots a little. Put it first inside a `relative overflow-hidden` row whose buttons are `relative` with no background of their own.
 * `pad` and `gap` are the row's padding and the gap between its buttons, in rem.
 */
export function SlidingPill({
  index,
  count,
  pad,
  gap = 0,
  className,
}: {
  index: number;
  count: number;
  pad: number;
  gap?: number;
  className?: string;
}) {
  const segment = `((100% - ${2 * pad + (count - 1) * gap}rem) / ${count})`;
  return (
    <span
      aria-hidden
      className={cn("fx-pill pointer-events-none absolute", className)}
      style={{
        insetInlineStart: `calc(${pad}rem + ${index} * (${segment} + ${gap}rem))`,
        top: `${pad}rem`,
        bottom: `${pad}rem`,
        width: `calc${segment}`,
      }}
    />
  );
}

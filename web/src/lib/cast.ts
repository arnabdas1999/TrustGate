/** The trim colour of each flag's character, in the order Flagsmith lists the flags. These are
 * cool neutrals on purpose: red, amber, green and cyan are state colours in this app (culprit,
 * needs you, cleared or fixed, under the scan), so no character may wear one. The line-up and
 * the small faces on the incident cards use the same list. */
export const CAST_COLORS = ["#9db4e8", "#d3dbee", "#7fa2dc", "#b6c4e2", "#8fb1e6", "#c5cfe8", "#6f95d6", "#a9b9dd"];

export const castColor = (i: number) => CAST_COLORS[i % CAST_COLORS.length];

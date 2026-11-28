/** One colour per changed flag, in the order Flagsmith lists them: the 3D line-up and the small
 * faces on the incident cards use the same ones, so a flag keeps its colour across the app. */
export const CAST_COLORS = ["#f472b6", "#fbbf24", "#a3e635", "#ff8a4c", "#38bdf8", "#e879f9", "#2dd4bf", "#fb7185"];

export const castColor = (i: number) => CAST_COLORS[i % CAST_COLORS.length];

import { Gradient } from '../types/types';
import {
    ansi256ToRgb as grftiAnsi256ToRgb,
    gradient as grftiGradient,
    mixRgb,
    tryParseRgb,
} from 'grfti';

export type ThemeColors = Record<string, string | Record<string, string>>;

// chartscii's `green` predates the CSS palette and means pure green, not CSS #008000,
// so this table is consulted before grfti's.
export const NAMED_COLORS: Record<string, [number, number, number]> = {
    red: [255, 0, 0],
    green: [0, 255, 0],
    blue: [0, 0, 255],
    yellow: [255, 255, 0],
    cyan: [0, 255, 255],
    magenta: [255, 0, 255],
    purple: [128, 0, 128],
    orange: [255, 165, 0],
    pink: [255, 192, 203],
    white: [255, 255, 255],
    black: [0, 0, 0],
    gray: [128, 128, 128],
    grey: [128, 128, 128],
    marine: [0, 119, 190],
    lime: [0, 255, 0],
    teal: [0, 128, 128],
    navy: [0, 0, 128],
    maroon: [128, 0, 0],
    olive: [128, 128, 0],
    aqua: [0, 255, 255],
    coral: [255, 127, 80],
    salmon: [250, 128, 114],
    gold: [255, 215, 0],
    violet: [238, 130, 238],
    indigo: [75, 0, 130],
    turquoise: [64, 224, 208],
    crimson: [220, 20, 60],
    chocolate: [210, 105, 30],
    tomato: [255, 99, 71],
    skyblue: [135, 206, 235]
};

export function isGradientObject(color: any): color is Gradient {
    return typeof color === 'object' && color !== null && color.type === 'gradient' && Array.isArray(color.colors);
}

export function isGradientString(color: any): boolean {
    return typeof color === 'string' && color.startsWith('gradient(') && color.endsWith(')');
}

export function isGradient(color: any): color is Gradient {
    return isGradientObject(color) || isGradientString(color);
}

/**
 * Parse a gradient string into a Gradient object, via grfti.
 *
 * Format: "gradient(color1,color2,...:option1:option2:...)"
 *
 * Colours may be names, hex, `rgb()`, `hsl()`, `oklch()`, ANSI escapes or a grfti
 * preset name; options are any grfti flag (direction, reverse, interpolation space).
 * Colour tokens are kept exactly as written so theme lookups still apply.
 */
export function parseGradient(value: string): Gradient | string {
    if (!isGradientString(value)) return value;

    try {
        const parsed = grftiGradient(value);
        const direction = value.match(/:\s*(horizontal|vertical|diagonal)\s*(?=[:)]|\s*$)/i);
        const reverse = /:\s*(reverse|reversed|rev|r)\s*(?=[:)]|\s*$)/i.test(value);

        // grfti bakes `:reverse` into stop order; chartscii's formatters flip the
        // sample position instead, and the two round differently on exact halves.
        const stops = reverse ? [...parsed.stops].reverse() : parsed.stops;

        return {
            type: 'gradient',
            colors: stops.map((stop) => stop.source ?? stop.color.hex),
            ...(direction ? { direction: direction[1].toLowerCase() as Gradient['direction'] } : {}),
            ...(reverse ? { reverse: true } : {})
        };
    } catch {
        return value;
    }
}

export function normalizeColor(color: string | Gradient | undefined): string | Gradient | undefined {
    if (typeof color === 'string' && isGradientString(color)) {
        return parseGradient(color);
    }
    return color;
}

export function extractRgbFromAnsi(ansiCode: string): [number, number, number] | null {
    const parsed = tryParseRgb(ansiCode);
    return parsed === undefined ? null : [parsed.r, parsed.g, parsed.b];
}

export function parseColorToRgb(color: string, themeColors?: ThemeColors): [number, number, number] {
    if (color.startsWith('\x1b[')) {
        const rgb = extractRgbFromAnsi(color);
        if (rgb) return rgb;
    }

    if (themeColors && !color.startsWith('#')) {
        const themeColor = themeColors[color.toLowerCase()];
        if (typeof themeColor === 'string') {
            const rgb = extractRgbFromAnsi(themeColor);
            if (rgb) return rgb;
        }
    }

    const named = NAMED_COLORS[color.toLowerCase()];
    if (named) return named;

    const parsed = tryParseRgb(color);
    return parsed === undefined ? [255, 255, 255] : [parsed.r, parsed.g, parsed.b];
}

export function interpolateRgb(
    color1: [number, number, number],
    color2: [number, number, number],
    t: number
): [number, number, number] {
    const mixed = mixRgb(
        { r: color1[0], g: color1[1], b: color1[2], alpha: 1 },
        { r: color2[0], g: color2[1], b: color2[2], alpha: 1 },
        t,
        'rgb'
    );
    return [mixed.r, mixed.g, mixed.b];
}

export function getColorAtPosition(gradient: Gradient, position: number, themeColors?: ThemeColors): [number, number, number] {
    const { colors } = gradient;
    if (colors.length === 0) return [255, 255, 255];
    if (colors.length === 1) return parseColorToRgb(colors[0], themeColors);

    const clampedPosition = Math.max(0, Math.min(1, position));
    const scaledPosition = clampedPosition * (colors.length - 1);
    const lowerIndex = Math.floor(scaledPosition);
    const upperIndex = Math.min(lowerIndex + 1, colors.length - 1);
    const localT = scaledPosition - lowerIndex;

    const color1 = parseColorToRgb(colors[lowerIndex], themeColors);
    const color2 = parseColorToRgb(colors[upperIndex], themeColors);
    return interpolateRgb(color1, color2, localT);
}

export function applyGradientToText(text: string, gradient: Gradient, themeColors?: ThemeColors): string {
    const { colors } = gradient;
    if (colors.length === 0 || text.length === 0) return text;

    const chars = [...text];

    if (colors.length === 1) {
        const [r, g, b] = parseColorToRgb(colors[0], themeColors);
        return `\x1b[38;2;${r};${g};${b}m${text}\x1b[0m`;
    }

    return chars
        .map((char, index) => {
            const base = chars.length > 1 ? index / (chars.length - 1) : 0;
            const position = gradient.reverse ? 1 - base : base;
            const [r, g, b] = getColorAtPosition(gradient, position, themeColors);
            return `\x1b[38;2;${r};${g};${b}m${char}\x1b[39m`;
        })
        .join('');
}

export function interpolateGradientColor(gradient: Gradient, index: number, total: number, themeColors?: ThemeColors): string {
    const { colors } = gradient;
    if (colors.length === 0) return '';
    if (colors.length === 1) return colors[0];

    const position = total > 1 ? index / (total - 1) : 0;
    const [r, g, b] = getColorAtPosition(gradient, position, themeColors);

    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export { grftiAnsi256ToRgb as ansi256ToRgb };

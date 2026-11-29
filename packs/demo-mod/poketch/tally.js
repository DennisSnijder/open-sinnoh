// Built from tally.ts by `opensinnoh build`. Do not edit: change the TypeScript and build again.
const BUTTON = { x: 72, y: 104, width: 80, height: 40 };
const inside = (p, r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
export function init() {
    return { taps: 0, pressed: false, steps: 0, hp: '' };
}
export function step(s, input) {
    const on = input.touch !== null && inside(input.touch, BUTTON);
    const lead = input.party.find((m) => !m.egg);
    return { taps: s.taps + (on && input.tapped ? 1 : 0), pressed: on, steps: input.steps, hp: lead ? `${lead.hp}/${lead.maxHp}` : '' };
}
/** The button: a frame in ink (palette 1), filled while pressed (palette 8). */
function button(pressed) {
    let data = '';
    for (let y = 0; y < BUTTON.height; y++)
        for (let x = 0; x < BUTTON.width; x++)
            data += x === 0 || y === 0 || x === BUTTON.width - 1 || y === BUTTON.height - 1 ? '1' : pressed ? '8' : '0';
    return data;
}
export function view(s) {
    return {
        bitmap: { ...BUTTON, scale: 1, data: button(s.pressed) },
        text: [
            { text: 'TALLY', x: 112, y: 32, align: 'center' },
            { text: String(s.taps), x: 112, y: 64, align: 'center' },
            { text: '+1', x: 112, y: 116, align: 'center' },
            { text: s.hp ? `HP ${s.hp}` : '', x: 24, y: 152 },
        ],
        targets: [BUTTON],
        info: { taps: s.taps, steps: s.steps, hp: s.hp },
    };
}

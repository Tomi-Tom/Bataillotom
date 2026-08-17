import { describe, it, expect } from 'vitest';
import {
  decodeClientFrame,
  decodeServerFrame,
  encodeFrame,
  isNotify,
  MAX_FRAME_BYTES,
  NO_ACK,
} from './transport.js';

describe('transport — cadrage', () => {
  it('fait l’aller-retour d’une demande', () => {
    const raw = encodeFrame({ t: 'req', id: 7, e: 'game:slap', d: {} });
    expect(decodeClientFrame(raw)).toEqual({ t: 'req', id: 7, e: 'game:slap', d: {} });
  });

  it('fait l’aller-retour d’un accusé', () => {
    const raw = encodeFrame({ t: 'ack', id: 7, r: { ok: true, won: true, retard: 0 } });
    expect(decodeServerFrame(raw)).toEqual({
      t: 'ack',
      id: 7,
      r: { ok: true, won: true, retard: 0 },
    });
  });

  it('fait l’aller-retour d’un évènement poussé', () => {
    const raw = encodeFrame({ t: 'ev', e: 'game:event', d: { seat: 2 } });
    expect(decodeServerFrame(raw)).toEqual({ t: 'ev', e: 'game:event', d: { seat: 2 } });
  });

  it('conserve les champs libres d’un accusé heureux', () => {
    const frame = decodeServerFrame(
      encodeFrame({ t: 'ack', id: 1, r: { ok: true, won: false, retard: 42, waitedMs: 98 } }),
    );
    expect(frame).not.toBeNull();
    if (frame?.t !== 'ack' || !frame.r.ok) throw new Error('accusé attendu');
    expect(frame.r.retard).toBe(42);
    expect(frame.r.waitedMs).toBe(98);
  });
});

describe('transport — ce qui vient du réseau n’est jamais cru', () => {
  it('refuse ce qui n’est pas du JSON', () => {
    expect(decodeClientFrame('{')).toBeNull();
    expect(decodeServerFrame('nope')).toBeNull();
  });

  it('refuse ce qui n’est pas une chaîne', () => {
    expect(decodeClientFrame(new ArrayBuffer(8))).toBeNull();
    expect(decodeClientFrame(null)).toBeNull();
  });

  it('refuse un tableau ou un scalaire à la racine', () => {
    expect(decodeClientFrame('[1,2,3]')).toBeNull();
    expect(decodeServerFrame('42')).toBeNull();
    expect(decodeServerFrame('null')).toBeNull();
  });

  it('refuse un cadre sans type connu', () => {
    expect(decodeClientFrame('{"t":"ev","e":"x"}')).toBeNull();
    expect(decodeServerFrame('{"t":"req","id":1,"e":"x"}')).toBeNull();
  });

  it('refuse un numéro de corrélation qui n’en est pas un', () => {
    expect(decodeClientFrame('{"t":"req","id":-1,"e":"x"}')).toBeNull();
    expect(decodeClientFrame('{"t":"req","id":1.5,"e":"x"}')).toBeNull();
    expect(decodeClientFrame('{"t":"req","id":"1","e":"x"}')).toBeNull();
  });

  it('refuse un nom d’évènement vide ou absent', () => {
    expect(decodeClientFrame('{"t":"req","id":1,"e":""}')).toBeNull();
    expect(decodeServerFrame('{"t":"ev","d":1}')).toBeNull();
  });

  it('refuse un refus sans motif', () => {
    expect(decodeServerFrame('{"t":"ack","id":1,"r":{"ok":false}}')).toBeNull();
    expect(decodeServerFrame('{"t":"ack","id":1,"r":{"ok":"oui"}}')).toBeNull();
    expect(decodeServerFrame('{"t":"ack","id":1,"r":null}')).toBeNull();
  });

  it('rejette un cadre trop gros AVANT de l’analyser', () => {
    // Offrir l’analyse de dix mégaoctets à l’attaquant, c’est lui offrir la
    // dépense : la limite se juge sur la longueur, pas sur le contenu.
    const enormous = `{"t":"req","id":1,"e":"x","d":"${'a'.repeat(MAX_FRAME_BYTES)}"}`;
    expect(decodeClientFrame(enormous)).toBeNull();
  });
});

describe('transport — les demandes sans accusé', () => {
  it('réserve le numéro zéro à ce qui n’attend pas de réponse', () => {
    const frame = decodeClientFrame(encodeFrame({ t: 'req', id: NO_ACK, e: 'game:pose', d: {} }));
    expect(frame).not.toBeNull();
    expect(isNotify(frame!)).toBe(true);
  });

  it('ne confond pas une demande numérotée avec une notification', () => {
    const frame = decodeClientFrame(encodeFrame({ t: 'req', id: 1, e: 'room:join', d: {} }));
    expect(isNotify(frame!)).toBe(false);
  });
});

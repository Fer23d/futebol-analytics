import { describe, expect, it } from 'vitest';
import { ageFrom, effectiveHrMax, estimateHrMax, validateProfile, type AthleteProfile } from './profile';

const base: Partial<AthleteProfile> = { name: 'Lucas Prado', number: 10, role: 'MEI', consent: true };
const other = { ...base, id: 'x', number: 9 } as AthleteProfile;

describe('perfil do atleta', () => {
  it('aceita o mínimo obrigatório', () => {
    expect(validateProfile(base, [other])).toEqual({});
  });

  it('exige nome, número, posição e consentimento', () => {
    const e = validateProfile({}, []);
    expect(Object.keys(e).sort()).toEqual(['consent', 'name', 'number', 'role']);
  });

  it('bloqueia número repetido, mas não contra o próprio atleta', () => {
    expect(validateProfile({ ...base, number: 9 }, [other]).number).toMatch(/já é de outro/);
    expect(validateProfile({ ...base, id: 'x', number: 9 }, [other]).number).toBeUndefined();
  });

  it('pede responsável para menor de idade', () => {
    const year = new Date().getFullYear() - 15;
    const e = validateProfile({ ...base, birthDate: `${year}-01-01` }, []);
    expect(e.guardianName).toBeDefined();
    expect(validateProfile({ ...base, birthDate: `${year}-01-01`, guardianName: 'Maria' }, []).guardianName).toBeUndefined();
  });

  it('valida faixas fisiológicas', () => {
    const e = validateProfile({ ...base, hrMax: 120, hrRest: 130, heightCm: 50 }, []);
    expect(e.hrMax).toBeDefined();
    expect(e.heightCm).toBeDefined();
  });

  it('estima FC máxima pela idade quando não informada', () => {
    const today = new Date(2026, 11, 6); // data local (evita fuso)
    expect(ageFrom('2000-12-07', today)).toBe(25);
    expect(ageFrom('2000-12-06', today)).toBe(26);
    expect(estimateHrMax(undefined)).toBeNull();
    expect(effectiveHrMax({ hrMax: 201 })).toEqual({ value: 201, source: 'informada' });
    expect(effectiveHrMax({}).source).toBe('padrão');
  });
});

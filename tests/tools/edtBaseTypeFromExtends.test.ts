/**
 * An EDT's base type comes from the EDT it extends.
 *
 * Without `edtType`, both writers wrote AxEdtString — so `extends: "AmountCur"`
 * gave a string EDT extending a real one. These cases pin which parents decide
 * the type and which leave the caller's properties alone. Parent names are
 * unique per case because bridgeEdtBaseType caches by name.
 */
import { describe, expect, it, vi } from 'vitest';
import { withEdtTypeFromExtends, bridgeEdtBaseTypeName } from '../../src/tools/write/edtBaseTypeFromExtends.js';
import { XmlTemplateGenerator } from '../../src/tools/xml/xmlTemplateGenerator.js';

const bridgeWith = (baseType: string | undefined) =>
  ({ isReady: true, readEdt: vi.fn(async () => (baseType ? { baseType } : null)) }) as any;

/** A symbol-index stand-in whose edt_metadata chain ends in a primitive. */
const dbWith = (
  rows: Record<string, { extends: string | null; enum_type?: string | null; string_size?: number | null }>,
) =>
  ({
    prepare: () => ({
      get: (name: string) => (rows[name] ? { enum_type: null, string_size: null, ...rows[name] } : undefined),
    }),
  }) as any;

describe('withEdtTypeFromExtends', () => {
  it('takes Real from a real parent via the bridge', async () => {
    const props = await withEdtTypeFromExtends({ extends: 'ParentReal1' }, bridgeWith('Real'), undefined);
    expect(props?.edtType).toBe('Real');
    expect(props?.extends).toBe('ParentReal1');
  });

  it('falls back to the symbol index when the bridge cannot say', async () => {
    const db = dbWith({ ParentDate1: { extends: 'Date' } });
    const props = await withEdtTypeFromExtends({ extends: 'ParentDate1' }, bridgeWith(undefined), db);
    expect(props?.edtType).toBe('Date');
  });

  it('keeps an explicit edtType', async () => {
    const props = { extends: 'ParentReal2', edtType: 'Int64' };
    await expect(withEdtTypeFromExtends(props, bridgeWith('Real'), undefined)).resolves.toBe(props);
  });

  it('leaves string and enum parents, and unresolved ones, to the writers', async () => {
    for (const [parent, bridge] of [
      ['ParentString1', bridgeWith('String')],
      ['ParentEnum1', bridgeWith('Enum')],
      ['ParentUnknown1', bridgeWith(undefined)],
    ] as const) {
      const props = { extends: parent };
      await expect(withEdtTypeFromExtends(props, bridge, undefined)).resolves.toBe(props);
    }
  });

  it('strips a primitive extends and promotes it to edtType (Guid, no bridge, no db)', async () => {
    const props = await withEdtTypeFromExtends({ extends: 'Guid' }, undefined, undefined);
    expect(props?.edtType).toBe('Guid');
    expect(props?.extends).toBeUndefined();
  });

  it('strips a primitive extends regardless of bridge availability', async () => {
    // The bridge cannot resolve primitive names as EDTs; the primitive path must not
    // fall through to the bridge lookup and re-add `extends` via a baseType return.
    const props = await withEdtTypeFromExtends({ extends: 'Guid' }, bridgeWith(undefined), undefined);
    expect(props?.edtType).toBe('Guid');
    expect(props?.extends).toBeUndefined();
  });

  it('strips a primitive extends and writes correct AxEdtGuid XML (no bridge, no db)', async () => {
    const props = await withEdtTypeFromExtends({ extends: 'Guid', label: '@X:MyGuidId' }, undefined, undefined);
    const xml = XmlTemplateGenerator.generateAxEdtXml('MyGuidId', props);
    expect(xml).toContain('i:type="AxEdtGuid"');
    expect(xml).not.toContain('<Extends>');
  });

  it('does nothing without extends', async () => {
    await expect(withEdtTypeFromExtends(undefined, bridgeWith('Real'), undefined)).resolves.toBeUndefined();
    const props = { label: '@X:Y' };
    await expect(withEdtTypeFromExtends(props, bridgeWith('Real'), undefined)).resolves.toBe(props);
  });

  it('gives the XML template a real EDT when there is no bridge', async () => {
    const db = dbWith({ ParentReal3: { extends: 'Real' } });
    const props = await withEdtTypeFromExtends({ extends: 'ParentReal3' }, undefined, db);
    const xml = XmlTemplateGenerator.generateAxEdtXml('MyRebateAmount', props);
    expect(xml).toContain('i:type="AxEdtReal"');
    expect(xml).not.toContain('<StringSize>');
  });
});

describe('withEdtTypeFromExtends — enum parents', () => {
  // Every shipped child of an enum EDT is AxEdtEnum with its own <EnumType>, equal to
  // the parent's (1,512 of 1,512). Before, an enum parent was left alone and both
  // writers produced a string EDT.
  const enumBridge = (enumType: string) =>
    ({ isReady: true, readEdt: vi.fn(async () => ({ baseType: 'Enum', enumType })) }) as any;

  it('takes Enum and the enum from the parent via the bridge', async () => {
    const props = await withEdtTypeFromExtends({ extends: 'EnumParent1' }, enumBridge('NoYes'), undefined);
    expect(props?.edtType).toBe('Enum');
    expect(props?.enumType).toBe('NoYes');
  });

  it('follows the index chain when there is no bridge', async () => {
    // A custom EDT extending NoYesId, which is a root enum EDT on NoYes.
    const db = dbWith({ EnumParent2: { extends: 'NoYesId' }, NoYesId: { extends: null, enum_type: 'NoYes' } });
    const props = await withEdtTypeFromExtends({ extends: 'EnumParent2' }, undefined, db);
    expect(props).toMatchObject({ edtType: 'Enum', enumType: 'NoYes' });
  });

  it('completes an explicit edtType Enum that names no enum', async () => {
    const props = await withEdtTypeFromExtends({ extends: 'EnumParent3', edtType: 'AxEdtEnum' }, enumBridge('NoYes'), undefined);
    expect(props).toMatchObject({ edtType: 'Enum', enumType: 'NoYes' });
  });

  it('keeps an explicit enumType', async () => {
    const props = { extends: 'EnumParent4', edtType: 'Enum', enumType: 'SalesStatus' };
    await expect(withEdtTypeFromExtends(props, enumBridge('NoYes'), undefined)).resolves.toBe(props);
  });

  it('writes <EnumType> after <TableReferences /> in the XML template, as shipped EDTs do', async () => {
    const props = await withEdtTypeFromExtends({ extends: 'EnumParent5' }, enumBridge('NoYes'), undefined);
    const xml = XmlTemplateGenerator.generateAxEdtXml('MyApprovedFlag', props);
    expect(xml).toContain('i:type="AxEdtEnum"');
    expect(xml).toMatch(/<TableReferences \/>\s*<EnumType>NoYes<\/EnumType>\s*<\/AxEdt>/);
  });
});

describe('generateAxEdtXml — Guid primitive as extends', () => {
  // Defensive: even when `withEdtTypeFromExtends` is not called, passing
  // `extends: "Guid"` directly to the XML generator must produce correct output.
  it('uses i:type="AxEdtGuid" and omits <Extends> when extends is the Guid primitive', () => {
    const xml = XmlTemplateGenerator.generateAxEdtXml('ContosoSessionId', { extends: 'Guid' });
    expect(xml).toContain('i:type="AxEdtGuid"');
    expect(xml).not.toContain('<Extends>');
  });

  it('uses the explicit edtType when both edtType and a real parent EDT are given', () => {
    const xml = XmlTemplateGenerator.generateAxEdtXml('ContosoChildGuid', { edtType: 'Guid', extends: 'SomeParentGuidEdt' });
    expect(xml).toContain('i:type="AxEdtGuid"');
    expect(xml).toContain('<Extends>SomeParentGuidEdt</Extends>');
  });
});

describe('bridgeEdtBaseTypeName', () => {
  it('strips the AxEdt prefix the bridge switch does not know', () => {
    expect(bridgeEdtBaseTypeName('AxEdtReal')).toBe('Real');
    expect(bridgeEdtBaseTypeName('AxEdtUtcDateTime')).toBe('UtcDateTime');
    expect(bridgeEdtBaseTypeName('axedtint64')).toBe('int64');
    expect(bridgeEdtBaseTypeName('Date')).toBe('Date');
    expect(bridgeEdtBaseTypeName(undefined)).toBeUndefined();
  });
});

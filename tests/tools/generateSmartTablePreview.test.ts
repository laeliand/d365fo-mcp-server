/**
 * generate_object(scaffold, table, preview=true) — finding #21.
 *
 * scaffold is generation-only by name but the Windows path writes the file, and
 * undo_last_modification cannot clean that up (PackagesLocalDirectory is not a
 * git repo). preview=true is the no-write route.
 *
 * This file exists separately from code-generation.test.ts because it must run
 * with NO resolvable PackagesLocalDirectory — the dev VM has K:\AosService, so
 * the shared suite silently takes the happy path and only CI would catch a
 * preview that still demands a write location.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handleGenerateSmartTable } from '../../src/tools/smart/generateSmartTable';

vi.mock('../../src/utils/configManager', () => ({
  getConfigManager: vi.fn(() => ({
    ensureLoaded: vi.fn(async () => {}),
    // The machine has no D365FO installation — every source is exhausted.
    getPackagePath: vi.fn(() => null),
    getCustomPackagesPath: vi.fn(async () => null),
    getProjectPath: vi.fn(async () => null),
    getSolutionPath: vi.fn(async () => null),
    getModelName: vi.fn(() => null),
    getAutoDetectedModelName: vi.fn(async () => null),
    getContext: vi.fn(() => null),
  })),
  fallbackPackagePath: vi.fn(() => 'C:\\AosService\\PackagesLocalDirectory'),
  extractModelFromFilePath: vi.fn(() => null),
}));

const symbolIndex = {
  getReadDb: () => ({
    prepare: () => ({ all: () => [], get: () => undefined, run: () => {} }),
  }),
} as any;

describe('scaffold table preview=true (#21)', () => {
  beforeEach(() => {
    // Force the Windows branch — the one that writes to disk.
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    vi.stubEnv('EXTENSION_PREFIX', '');
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    vi.unstubAllEnvs();
  });

  it('returns the XML without demanding a PackagesLocalDirectory', async () => {
    const result = await handleGenerateSmartTable(
      {
        name: 'ConDemoPreview',
        modelName: 'MyModel',
        preview: true,
        fields: [{ name: 'NoteId', edt: 'Description' }],
      },
      symbolIndex,
    );

    const text = result?.content[0].text as string;
    expect(text).not.toMatch(/Cannot determine PackagesLocalDirectory/);
    expect(text).toContain('nothing was written to disk');
    expect(text).toContain('<AxTable');
    expect(text).toContain('<Name>NoteId</Name>');
  });

  it('does not tie a key field to itself when its EDT points back at the table', async () => {
    const db = {
      getReadDb: () => ({
        prepare: (sql: string) => ({
          all: () => [],
          // The final table name: the model name is applied as the object prefix.
          get: () => (sql.includes('edt_metadata') ? { reference_table: 'MyModelConDemoKey' } : undefined),
          run: () => {},
        }),
      }),
    } as any;
    const result = await handleGenerateSmartTable(
      {
        name: 'ConDemoKey',
        modelName: 'MyModel',
        preview: true,
        fields: [{ name: 'ConDemoKeyId', edt: 'ConDemoKeyId' }, { name: 'ParentKey', edt: 'ConDemoKeyId' }],
      },
      db,
    );

    const text = result?.content[0].text as string;
    expect(text).not.toContain('<Field>ConDemoKeyId</Field>');
    expect(text).toContain('<Field>ParentKey</Field>');
  });

  it('still refuses a real (non-preview) scaffold with no write location', async () => {
    await expect(
      handleGenerateSmartTable(
        { name: 'ConDemoReal', modelName: 'MyModel', fields: [{ name: 'NoteId' }] },
        symbolIndex,
      ),
    ).rejects.toThrow(/Cannot determine PackagesLocalDirectory/);
  });
});

describe('parameter table scaffold (TableGroup=Parameter)', () => {
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    vi.stubEnv('EXTENSION_PREFIX', '');
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    vi.unstubAllEnvs();
  });

  async function buildParamTable() {
    return handleGenerateSmartTable(
      {
        name: 'ContosoFinvoiceParam',
        modelName: 'MyModel',
        tableGroup: 'Parameter',
        preview: true,
        fields: [{ name: 'Key', edt: 'ParameterSetId' }, { name: 'SendByEmail', edt: 'NoYesId' }],
      },
      symbolIndex,
    );
  }

  function extractKeyFieldBlock(text: string): string {
    const keyNamePos = text.indexOf('<Name>Key</Name>');
    if (keyNamePos === -1) return '';
    const blockStart = text.lastIndexOf('<AxTableField ', keyNamePos);
    const blockEnd = text.indexOf('</AxTableField>', keyNamePos) + '</AxTableField>'.length;
    return text.slice(blockStart, blockEnd);
  }

  it('Key field is not mandatory (singleton Key=0 must be valid)', async () => {
    const result = await buildParamTable();
    const text = result?.content[0].text as string;
    expect(text).toContain('<AxTable');
    expect(text).toContain('<Name>Key</Name>');
    // Key=0 is the singleton sentinel; Mandatory=Yes on an int means non-zero required
    const keyFieldBlock = extractKeyFieldBlock(text);
    expect(keyFieldBlock).not.toContain('<Mandatory>Yes</Mandatory>');
  });

  it('Key field has AllowEdit=No and AllowEditOnCreate=No', async () => {
    const result = await buildParamTable();
    const text = result?.content[0].text as string;
    const keyFieldBlock = extractKeyFieldBlock(text);
    expect(keyFieldBlock).toContain('<AllowEdit>No</AllowEdit>');
    expect(keyFieldBlock).toContain('<AllowEditOnCreate>No</AllowEditOnCreate>');
  });

  it('auto-generates initValue() method that sets Key=0', async () => {
    const result = await buildParamTable();
    const text = result?.content[0].text as string;
    expect(text).toContain('initValue');
    expect(text).toContain('this.Key = 0');
  });

  it('Key field not mandatory even when primaryKeyFields explicitly includes Key', async () => {
    // Regression guard for the bypass: when primaryKeyFields=['Key'] is passed, the
    // primaryKeyFields handler used to set f.mandatory=true before the builder ran,
    // causing the builder to write <Mandatory>Yes</Mandatory> which optionalFields
    // in applyKeyFields did not remove.
    const result = await handleGenerateSmartTable(
      {
        name: 'ContosoFinvoiceParam',
        modelName: 'MyModel',
        tableGroup: 'Parameter',
        preview: true,
        fields: [{ name: 'Key', edt: 'ParameterSetId' }, { name: 'SendByEmail', edt: 'NoYesId' }],
        primaryKeyFields: ['Key'],
      },
      symbolIndex,
    );
    const text = result?.content[0].text as string;
    const keyFieldBlock = extractKeyFieldBlock(text);
    expect(keyFieldBlock).not.toContain('<Mandatory>Yes</Mandatory>');
  });
});

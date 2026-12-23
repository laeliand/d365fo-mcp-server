/**
 * missingTableRelationProps — warns when xmlContent for a table has an
 * <AxTableRelation> block missing <RelationshipType> or <RelatedTableCardinality>.
 *
 * BPErrorTableRelationshipPropertiesCompleteness fires at build time, long
 * after the file was written, making the root cause hard to trace.  The check
 * is indentation-independent so it catches hand-written XML of any style.
 */

import { describe, it, expect } from 'vitest';
import { missingTableRelationProps } from '../../src/tools/xml/tableBpDefaults';

const TABLE_HEADER = `<?xml version="1.0" encoding="utf-8"?>
<AxTable xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
\t<Name>ContosoRentEquipmentTable</Name>
\t<Relations>
`;
const TABLE_FOOTER = `\t</Relations>
</AxTable>
`;

function relation(name: string, extras: string): string {
  return (
    `\t\t<AxTableRelation>\n` +
    `\t\t\t<Name>${name}</Name>\n` +
    extras +
    `\t\t</AxTableRelation>\n`
  );
}

const FULL_RELATION = relation('ContosoEquipment',
  `\t\t\t<RelatedTable>ContosoEquipmentTable</RelatedTable>\n` +
  `\t\t\t<RelatedTableCardinality>ExactlyOne</RelatedTableCardinality>\n` +
  `\t\t\t<RelationshipType>Association</RelationshipType>\n`,
);

const MISSING_BOTH = relation('ContosoCategory',
  `\t\t\t<RelatedTable>ContosoEquipmentCategoryTable</RelatedTable>\n`,
);

const MISSING_RELATIONSHIP_TYPE = relation('ContosoGroup',
  `\t\t\t<RelatedTable>ContosoEquipmentGroupTable</RelatedTable>\n` +
  `\t\t\t<RelatedTableCardinality>ExactlyOne</RelatedTableCardinality>\n`,
);

const MISSING_CARDINALITY = relation('ContosoType',
  `\t\t\t<RelatedTable>ContosoEquipmentTypeTable</RelatedTable>\n` +
  `\t\t\t<RelationshipType>Association</RelationshipType>\n`,
);

describe('missingTableRelationProps', () => {
  it('returns empty array when all relations have both properties', () => {
    const xml = TABLE_HEADER + FULL_RELATION + TABLE_FOOTER;
    expect(missingTableRelationProps(xml)).toHaveLength(0);
  });

  it('reports a relation missing both RelationshipType and RelatedTableCardinality', () => {
    const xml = TABLE_HEADER + MISSING_BOTH + TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('ContosoCategory');
    expect(result[0].missing).toContain('RelationshipType');
    expect(result[0].missing).toContain('RelatedTableCardinality');
  });

  it('reports a relation missing only RelationshipType', () => {
    const xml = TABLE_HEADER + MISSING_RELATIONSHIP_TYPE + TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('ContosoGroup');
    expect(result[0].missing).toEqual(['RelationshipType']);
  });

  it('reports a relation missing only RelatedTableCardinality', () => {
    const xml = TABLE_HEADER + MISSING_CARDINALITY + TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('ContosoType');
    expect(result[0].missing).toEqual(['RelatedTableCardinality']);
  });

  it('reports only incomplete relations when mixed with complete ones', () => {
    const xml = TABLE_HEADER + FULL_RELATION + MISSING_BOTH + TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('ContosoCategory');
  });

  it('reports all incomplete relations when multiple are missing props', () => {
    const xml = TABLE_HEADER + MISSING_BOTH + MISSING_RELATIONSHIP_TYPE + TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(2);
    expect(result.map(r => r.name)).toContain('ContosoCategory');
    expect(result.map(r => r.name)).toContain('ContosoGroup');
  });

  it('returns empty array for XML with no <AxTableRelation> blocks', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<AxTable xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
\t<Name>ContosoRentEquipmentTable</Name>
\t<Relations />
</AxTable>
`;
    expect(missingTableRelationProps(xml)).toHaveLength(0);
  });

  it('uses (unnamed) as the name when <Name> is absent', () => {
    const xml =
      TABLE_HEADER +
      `\t\t<AxTableRelation>\n` +
      `\t\t\t<RelatedTable>SomeTable</RelatedTable>\n` +
      `\t\t</AxTableRelation>\n` +
      TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('(unnamed)');
  });

  it('is not confused by <RelationshipType> in a sibling relation', () => {
    // First relation is complete; second is missing RelatedTableCardinality.
    const xml =
      TABLE_HEADER +
      FULL_RELATION +
      relation('ContosoSibling',
        `\t\t\t<RelatedTable>ContosoSiblingTable</RelatedTable>\n` +
        `\t\t\t<RelationshipType>Association</RelationshipType>\n`,
      ) +
      TABLE_FOOTER;
    const result = missingTableRelationProps(xml);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('ContosoSibling');
    expect(result[0].missing).toEqual(['RelatedTableCardinality']);
  });
});

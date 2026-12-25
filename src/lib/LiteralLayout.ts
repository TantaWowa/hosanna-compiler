import { HsSourceNode } from '../emitter/HsSourceNode.js';

const lineBudget = 1000;
const arrayRecord = 'hs_create_static_record([';

type Item = string | HsSourceNode | HsSourceNode[];

export class LiteralList extends HsSourceNode {
  constructor(readonly items: Item[], readonly recordHelper?: string) {
    super(null, null, null, recordHelper ? [recordHelper, ...items, ')'] : items);
  }
}

interface DirectRecord {
  extraWidth: number;
  expanded?: boolean;
}

interface Separator {
  offset: number;
  indent: string;
  record?: DirectRecord;
  wrap?: boolean;
}

export class LiteralLayout {
  private readonly separators: Separator[] = [];
  private readonly records: DirectRecord[] = [];
  private recordIndex = 0;
  private separatorIndex = 0;

  write(list: LiteralList, offset: () => number, emit: (items: Item[]) => void, indent: string) {
    let record: DirectRecord;
    if (list.recordHelper) {
      record = this.records[this.recordIndex++] ??= { extraWidth: arrayRecord.length - list.recordHelper.length };
      emit([record.expanded ? arrayRecord : list.recordHelper]);
    }
    for (const item of list.items) {
      if (item === ', ') {
        const separator = this.separators[this.separatorIndex++] ??= { offset: offset(), indent, record };
        emit([separator.wrap ? ',\n' + indent : item]);
      } else {
        emit([item]);
      }
    }
    if (record) emit([record.expanded ? '])' : ')']);
  }

  needsWrap(code: string) {
    let changed = false;
    let start = 0;
    let end = -1;
    for (let i = 0; i < this.separators.length; i++) {
      const position = this.separators[i].offset;
      if (position > end) {
        start = code.lastIndexOf('\n', position) + 1;
        end = code.indexOf('\n', position);
        if (end < 0) end = code.length;
      }
      if (end - start <= lineBudget) continue;
      let best = i;
      for (let j = i + 1; j < this.separators.length; j++) {
        const candidate = this.separators[j];
        if (candidate.offset >= end || candidate.offset >= start + lineBudget) break;
        if (candidate.record && !candidate.record.expanded &&
          candidate.offset + candidate.record.extraWidth >= start + lineBudget) continue;
        if (!candidate.record || this.separators[best].record) best = j;
      }
      i = best;
      const separator = this.separators[i];
      separator.wrap = true;
      changed = true;
      start = separator.offset + 2 - separator.indent.length;
      if (separator.record) {
        separator.record.expanded = true;
        start--;
      }
    }
    this.recordIndex = 0;
    this.separatorIndex = 0;
    return changed;
  }
}

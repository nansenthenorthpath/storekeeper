import { AppError } from '../../../common/errors/app-error';

export interface LineIssue {
  lineId: string;
  code: string;
  message: string;
  requested?: string;
  available?: string;
  blocked?: string;
  expired?: string;
}

export class PostingError extends AppError {
  constructor(readonly lines: LineIssue[]) {
    const codes = new Set(lines.map((line) => line.code));
    const code = codes.size === 1 ? [...codes][0]! : 'POSTING_FAILED';
    super(409, code, `${lines.length} line(s) cannot be posted`, { lines });
  }
}

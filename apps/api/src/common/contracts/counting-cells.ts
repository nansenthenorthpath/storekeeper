export abstract class CountingCells {
  abstract maskedCellIds(): Promise<ReadonlySet<string>>;
}

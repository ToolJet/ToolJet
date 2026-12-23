export type SourceOptions = {
  api_key: string;
};

export type QueryOptions = {
  operation: Operation | string;
  [field: string]: any;
};

export enum Operation {
  ListRaises = 'list_raises',
  ListLayoffs = 'list_layoffs',
  ExecutiveChanges = 'executive_changes',
  SearchCompanies = 'search_companies',
  ContractAwards = 'contract_awards',
}

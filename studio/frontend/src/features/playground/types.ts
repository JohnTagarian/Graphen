export type Source={occurrence_id:string,document_id:string,version:string,input_index:number,source:Record<string,unknown>};
export type Chunk={chunk_id:string,text:string,rank:number,sources:Source[],entities?:unknown[],assertions?:unknown[]};
export type Run={id:string,job_id:string,config_generation:string,snapshot_id:string,elapsed_ms:number,result:{question:string,status:string,tool:string,output:string,answer?:string|null,chunks:Chunk[]}};
export type EvidenceView={text:string,source:Source,upload_id:string|null,page_number:number|null,source_start:number|null,source_end:number|null};

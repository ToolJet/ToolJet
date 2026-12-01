import { Injectable } from '@nestjs/common';

// CE stub. No @Processor decorator — CE never consumes environment seed jobs.
@Injectable()
export class TjdbEnvSeedProcessor {}

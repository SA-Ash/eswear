import { HttpStatus, Injectable } from "@nestjs/common";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import { StorageService } from "../../infra/storage/storage.types";
import { UsersService } from "../users/users.service";
import { UploadsService } from "./uploads.service";

export interface AvatarJob {
  kind: "avatar";
  userId: string;
  /** The raw upload (`uploads/avatar/{userId}/…`). */
  key: string;
}

@Injectable()
export class AvatarService {
  constructor(
    private readonly uploads: UploadsService,
    private readonly users: UsersService,
    private readonly queues: QueueService,
    private readonly storage: StorageService,
  ) {}

  /** Queues a finished upload for resizing, or removes the photo (`null`). */
  async set(userId: string, key: string | null): Promise<void> {
    if (key === null) {
      const { previous } = await this.users.setAvatarKey(userId, null);
      if (previous) await this.storage.delete(previous).catch(() => {});
      return;
    }
    if (!(await this.uploads.checkUploaded(userId, "avatar", key))) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "Upload the photo first, then save it",
        {
          avatarKey: "Upload not found",
        },
      );
    }
    const job: AvatarJob = { kind: "avatar", userId, key };
    await this.queues.add(QueueName.ImagesProcess, "avatar", job, {
      jobId: `avatar__${key.split("/").pop()}`,
    });
  }
}

import React from "react";
import { Alert, Button, Link, Stack, Typography } from "@mui/material";
import {
  CheckCircleOutline as SentIcon,
  MarkEmailUnread as EmailIcon,
  NotificationsNone as BellIcon,
} from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import BoldNames, { nameMarker } from "../utils/BoldNames";
import type { RequestRecipients } from "../utils/requestRecipients";
import { toSafeHttpUrl } from "../utils/url";

// Shown once, after a member's first request (Issue #258, D2). The one job is
// to get people to watch their email: some members rarely check it.
const RequestSentCard: React.FC<{
  recipients: RequestRecipients;
  onDone: () => void;
  chatLink?: string | null;
}> = ({ recipients, onDone, chatLink }) => {
  const { t } = useTranslation();
  const names = {
    owner: recipients.ownerName,
    holder: recipients.holderName ?? "",
  };
  const markers = { owner: nameMarker("owner"), holder: nameMarker("holder") };
  const safeChatLink = toSafeHttpUrl(chatLink);

  return (
    <Stack spacing={2} sx={{ overflowWrap: "anywhere" }}>
      <Stack spacing={0.5} alignItems="center">
        <SentIcon color="success" fontSize="large" />
        <Typography variant="h6" component="h2" fontWeight="bold" align="center">
          {t("item.requestSentTitle")}
        </Typography>
      </Stack>

      <Typography variant="body2">
        <BoldNames
          names={names}
          text={
            recipients.holderName
              ? t("item.requestSentWho", markers)
              : t("item.requestSentWhoSame", markers)
          }
        />
      </Typography>

      <Alert severity="info" icon={<EmailIcon fontSize="inherit" />}>
        <Typography variant="body2" fontWeight="bold">
          {t("item.requestSentWatchTitle")}
        </Typography>
        <Typography variant="body2">
          {t("item.requestSentWatchBody")}
        </Typography>
      </Alert>

      <Alert severity="info" icon={<BellIcon fontSize="inherit" />}>
        <Typography variant="body2">
          <strong>{t("item.requestSentTrackTitle")}</strong>{" "}
          {t("item.requestSentTrackBody")}
        </Typography>
      </Alert>

      <Typography variant="body2" color="text.secondary">
        {safeChatLink ? (
          <Link href={safeChatLink} target="_blank" rel="noopener noreferrer">
            {t("item.requestSentHelp")}
          </Link>
        ) : (
          t("item.requestSentHelp")
        )}
      </Typography>

      <Stack direction="row" justifyContent="flex-end">
        <Button variant="contained" size="large" onClick={onDone}>
          {t("emailVerification.done")}
        </Button>
      </Stack>
    </Stack>
  );
};

export default RequestSentCard;

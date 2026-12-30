// components/RequestConfirmationDialog.tsx - Updated to accept existing transactions
import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  CircularProgress,
  Chip,
  Divider,
  RadioGroup,
  FormControlLabel,
  Radio,
  FormControl,
  FormLabel,
  Select,
  MenuItem,
  InputLabel,
  Paper,
  TextField,
  Alert,
  Stepper,
  Step,
  StepLabel,
} from "@mui/material";
import {
  LocationOn as LocationOnIcon,
  NotificationImportant as NotificationIcon,
  MarkEmailUnread as EmailIcon,
  Edit as EditIcon,
  MenuBook as HolderPlaceIcon,
  MyLocation as YourPlaceIcon,
  CheckCircle as CheckCircleIcon,
} from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import { gql, useMutation, useQuery } from "@apollo/client";
import { GET_EXCHANGE_POINTS } from "../hook/user";
import {
  Item,
  User,
  TransactionLocation,
} from "../generated/graphql";
import type { RequestError } from "../utils/requestErrors";
import { openEmailVerificationDialog } from "../utils/emailVerification";
import EmailVerificationCard from "./EmailVerificationCard";
import { requestRecipients } from "../utils/requestRecipients";
import BoldNames, { nameMarker } from "../utils/BoldNames";
import RequestSentCard from "./RequestSentCard";
import AddressLocationField, {
  type ResolvedAddressLocation,
} from "./AddressLocationField";

/** A message shown above the buttons: why sending failed, or that it can go now. */
export type RequestNotice = RequestError | { kind: "verified" };

// Saves only the address. The server works out the location from it.
const SAVE_MEETING_ADDRESS = gql`
  mutation SaveMeetingAddress($address: String) {
    updateUser(address: $address) {
      id
      address
      location {
        latitude
        longitude
        geohash
      }
    }
  }
`;

/** The steps a new member must unlock before sending a request (Issue #258). */
type MissionStep = "verify" | "place" | "send";

/**
 * Colour by meaning, not by "something went wrong":
 * action needed = warning, not the person's fault = info,
 * something broke = error, done = success.
 */
function noticeSeverity(notice: RequestNotice): "warning" | "info" | "error" | "success" {
  switch (notice.kind) {
    case "verified":
      return "success";
    case "verification":
      return "warning";
    case "capacity":
    case "unavailable":
      return "info";
    default:
      return "error";
  }
}

const itemInfoCardSx = {
  mb: 3,
  p: 2,
  backgroundColor: "grey.50",
  borderRadius: 2,
};

const inlineOptionLabelSx = {
  display: "flex",
  alignItems: "center",
  gap: 1,
};

interface RequestConfirmationDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (location: TransactionLocation, locationIndex?: number, subject?: string, emailContent?: string) => void;
  loading: boolean;
  item: Item | null;
  owner: User | null;
  holder: User | null;
  requestor: User | null;
  chatLink?: string | null;
  requestEmailTemplate?: {
    subject: string;
    content: string;
  } | null;
  notice?: RequestNotice | null;
  // After a first request the same window shows "Request sent".
  sent?: boolean;
  onDone?: () => void;
}

const RequestConfirmationDialog: React.FC<RequestConfirmationDialogProps> = ({
  open,
  onClose,
  onConfirm,
  loading,
  item,
  owner,
  holder,
  requestor,
  chatLink,
  requestEmailTemplate,
  notice,
  sent = false,
  onDone,
}) => {
  const { t } = useTranslation();
  // Nothing is pre-selected: the person chooses where to meet (Issue #258, R7).
  const [selectedLocation, setSelectedLocation] =
    useState<TransactionLocation | null>(null);
  const [addressInput, setAddressInput] = useState("");
  const [savedAddress, setSavedAddress] = useState("");
  const [saveAddress] = useMutation(SAVE_MEETING_ADDRESS);
  // Verify before writing the request (Issue #258, D3, R4). Google sign-ins
  // and members who verified earlier skip this step.
  const [verifiedHere, setVerifiedHere] = useState(false);
  const needsVerification =
    !!requestor && !requestor.isVerified && !verifiedHere;
  // Fixed when the window opens, so finished steps stay visible as ticked.
  const [missionSteps, setMissionSteps] = useState<MissionStep[]>([]);
  const [selectedExchangePointIndex, setSelectedExchangePointIndex] =
    useState<number>(0);
  const itemName = item?.name || "";
  const applyItemName = (template: string) =>
    template.replace(/\{\{itemName\}\}/g, itemName);
  const defaultSubject = requestEmailTemplate?.subject.trim()
    ? applyItemName(requestEmailTemplate.subject)
    : t("admin.requestEmailSubject", "Request for Item: {{itemName}}", {
        itemName,
      });
  const defaultEmailContent = requestEmailTemplate?.content.trim()
    ? applyItemName(requestEmailTemplate.content)
    : t(
      "admin.requestEmailContent",
        "Hello,\n\nI would like to request the item '{{itemName}}'. Please let me know the next steps.\n\nThank you.",
        { itemName },
      );
  const [draftSubject, setDraftSubject] = useState(defaultSubject);
  const [draftEmailContent, setDraftEmailContent] = useState(defaultEmailContent);
  const [editingDraft, setEditingDraft] = useState(false);

  const recipients = requestRecipients(owner, holder);
  const displayHolder = holder || owner;

  // Get exchange point IDs for both holder and requestor
  const holderExchangePointIds = displayHolder?.exchangePoints || [];
  const requestorExchangePointIds = requestor?.exchangePoints || [];
  const allExchangePointIds = [
    ...new Set([...holderExchangePointIds, ...requestorExchangePointIds]),
  ];

  const { data: allExchangePointsData, loading: exchangePointsLoading } =
    useQuery(GET_EXCHANGE_POINTS, {
      variables: { limit: 100 }, // Adjust as needed
    });

  // Filter exchange points by IDs
  const exchangePointsData = {
    users:
      allExchangePointsData?.exchangePoints?.filter((exchangePoint: User) =>
        allExchangePointIds.includes(exchangePoint.id),
      ) || [],
  };

  useEffect(() => {
    // Reset state when dialog opens
    if (open) {
      setSelectedLocation(null);
      setSelectedExchangePointIndex(0);
      setAddressInput("");
      setSavedAddress("");
      setVerifiedHere(false);
      setEditingDraft(false);
      const steps: MissionStep[] = [];
      if (requestor && !requestor.isVerified) steps.push("verify");
      // "Where to meet" covers an address (if missing) and picking a place.
      const missingAddress = !(requestor?.address && requestor?.location);
      if ((requestor && !requestor.isVerified) || missingAddress) steps.push("place");
      steps.push("send");
      // Only show the strip when there is something to unlock.
      setMissionSteps(steps.length > 1 ? steps : []);
    }
  }, [open]);

  useEffect(() => {
    // Reset state when dialog opens
    setDraftSubject(defaultSubject);
    setDraftEmailContent(defaultEmailContent);
  }, [t, defaultSubject, defaultEmailContent]);

  // The requestor's meeting address: just saved here, or already on their profile.
  const requestorAddress =
    savedAddress ||
    (requestor?.address && requestor?.location ? requestor.address : "");
  const needsAddress = !requestorAddress;
  const holderAddress = displayHolder?.address || "";

  const selectedPlaceIsUsable =
    (selectedLocation === TransactionLocation.HolderLocation && !!holderAddress) ||
    (selectedLocation === TransactionLocation.RequestorLocation && !!requestorAddress);

  // Step 2 is only done once a meeting place is actually chosen.
  const activeMissionStep: MissionStep = needsVerification
    ? "verify"
    : needsAddress || !selectedPlaceIsUsable
      ? "place"
      : "send";
  const missionStepLabels: Record<MissionStep, string> = {
    verify: t("item.missionStepVerify", "Verify email"),
    place: t("item.missionStepPlace", "Where to meet"),
    send: t("item.missionStepSend", "Review and send"),
  };
  const missionStrip =
    missionSteps.length > 0 ? (
      // Stays at the top while the form scrolls.
      <Box
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 2,
          bgcolor: "background.paper",
          pt: 1,
          pb: 2,
          mb: 1,
        }}
      >
        <Stepper
          activeStep={missionSteps.indexOf(activeMissionStep)}
          alternativeLabel
        >
          {missionSteps.map((step) => (
            <Step key={step}>
              <StepLabel
                StepIconProps={{
                  // Brighter than the theme's dark success green so the ticks
                  // read as "done" at a glance (3.8:1 on white, passes WCAG
                  // 1.4.11). Phase 4: move into semanticTokens.
                  sx: { "&.Mui-completed": { color: "#2A9455" } },
                }}
              >
                {missionStepLabels[step]}
              </StepLabel>
            </Step>
          ))}
        </Stepper>
      </Box>
    ) : null;

  const handleUseAddress = async (resolvedAddress: ResolvedAddressLocation) => {
    await saveAddress({ variables: { address: resolvedAddress.address } });
    setSavedAddress(resolvedAddress.address);
    setSelectedLocation(TransactionLocation.RequestorLocation);
  };

  const handleConfirmRequest = () => {
    if (!selectedLocation || !selectedPlaceIsUsable) return;
    onConfirm(
      selectedLocation,
      selectedExchangePointIndex,
      draftSubject.trim() || defaultSubject,
      draftEmailContent.trim() || defaultEmailContent,
    );
  };

  // Get exchange point options based on selected location type
  const getExchangePointOptions = () => {
    if (!exchangePointsData?.users) return [];

    const targetExchangePointIds =
      selectedLocation === TransactionLocation.HolderPublicExchangePoint
        ? holderExchangePointIds
        : requestorExchangePointIds;

    return exchangePointsData.users.filter((ep: User) =>
      targetExchangePointIds.includes(ep.id),
    );
  };

  const exchangePointOptions = getExchangePointOptions();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={needsVerification || sent ? "xs" : "md"}
      fullWidth
      // Narrow side margins on phones so the window nearly fills the screen.
      PaperProps={{
        sx: {
          mx: { xs: 1, sm: 4 },
          width: { xs: "calc(100% - 16px)", sm: undefined },
        },
      }}
    >
      {sent ? (
        <DialogContent sx={{ p: 3 }}>
          <RequestSentCard
            recipients={recipients}
            onDone={onDone ?? onClose}
            chatLink={chatLink}
          />
        </DialogContent>
      ) : needsVerification ? (
        // Verifying is an account step, so it gets its own card, shown in
        // place of the request (one layer, no stacking).
        <DialogContent sx={{ p: 3 }}>
          {missionStrip}
          <EmailVerificationCard
            mode="blocking"
            showSuccess={false}
            onVerified={() => setVerifiedHere(true)}
            onExit={onClose}
          />
        </DialogContent>
      ) : (
        <>
          <DialogTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <NotificationIcon color="primary" />
              {t("item.requestToBorrow", "Request To Borrow")}
            </Box>
          </DialogTitle>

          <DialogContent>
            {missionStrip}
            {
              <Box>
                {/* Item Information */}
                {item && (
                  <Box sx={itemInfoCardSx}>
                    <Typography variant="h6" sx={{ fontWeight: "bold", mb: 1 }}>
                      {item.name}
                    </Typography>
                    <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 1 }}>
                      <Chip
                        label={`${t("item.condition", "Condition")}: ${item.condition
                          }`}
                        size="small"
                        variant="outlined"
                      />
                      <Chip
                        label={`${t("item.status", "Status")}: ${item.status}`}
                        size="small"
                        variant="outlined"
                        color={
                          item.status === "AVAILABLE"
                            ? "success"
                            : item.status === "EXCHANGEABLE"
                              ? "info"
                              : item.status === "GIFT"
                                ? "warning"
                                : "default"
                        }
                      />
                    </Box>
                    {item.language && (
                      <Typography variant="body2" color="text.secondary">
                        {t("item.language", "Language")}: {item.language}
                      </Typography>
                    )}
                  </Box>
                )}

                {savedAddress && (
                  <Box sx={{ mb: 2, display: "flex", alignItems: "center", gap: 1 }}>
                    <CheckCircleIcon color="success" fontSize="small" />
                    <Typography variant="body2">
                      {savedAddress}{" "}
                      <Typography component="span" variant="body2" color="text.secondary">
                        {t("item.meetAddressSaved", "Saved and selected as your handover address.")}
                      </Typography>
                    </Typography>
                  </Box>
                )}

                {/* Location Selection */}
                <Box sx={{ mb: 3 }}>
                  <FormControl component="fieldset" fullWidth>
                    <FormLabel component="legend" sx={{ mb: 2, fontWeight: "bold" }}>
                      <LocationOnIcon sx={{ mr: 1, verticalAlign: "middle" }} />
                      {needsAddress
                        ? t("item.addExchangeLocation", "Add exchange location")
                        : t("item.selectExchangeLocation", "Select Exchange Location")}
                    </FormLabel>

                    {needsAddress && (
                      <Box sx={{ mb: 2 }}>
                        <AddressLocationField
                          value={addressInput}
                          onChange={setAddressInput}
                          label={t("item.meetAddressLabel", "Handover address")}
                          placeholder={t(
                            "item.meetAddressPlaceholder",
                            "Street address or meeting place",
                          )}
                          helperText={t(
                            "item.meetAddressHelper",
                            "Enter the address, then confirm its position on the map.",
                          )}
                          notFoundMessage={t(
                            "item.meetAddressNotFound",
                            "We couldn't find that address. Check it and try again.",
                          )}
                          geocodeErrorMessage={t(
                            "item.meetAddressError",
                            "We couldn't process the address. Check your connection and try again.",
                          )}
                          resolveButtonLabel={t("item.meetAddressFind", "Find on map")}
                          resolvedTitle={t(
                            "item.meetAddressConfirmTitle",
                            "Confirm the location",
                          )}
                          confirmationHelp={t(
                            "item.meetAddressConfirmHelp",
                            "If the marker is correct, use this address. Otherwise, edit the address above and find it again.",
                          )}
                          confirmButtonLabel={t(
                            "item.meetAddressUse",
                            "Confirm and use this address",
                          )}
                          confirmErrorMessage={t(
                            "item.meetAddressError",
                            "We couldn't save the address. Check your connection and try again.",
                          )}
                          onConfirm={handleUseAddress}
                        />
                      </Box>
                    )}

                    <RadioGroup
                      value={selectedLocation ?? ""}
                      onChange={(event) =>
                        setSelectedLocation(event.target.value as TransactionLocation)
                      }
                    >
                      <FormControlLabel
                        value={TransactionLocation.HolderLocation}
                        control={<Radio />}
                        label={
                          <Box sx={inlineOptionLabelSx}>
                            <HolderPlaceIcon fontSize="small" color="action" />
                            <Box>
                              <Typography variant="body2">
                                {t("item.holderAddress", "Holder's Address")}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {displayHolder?.address || t("user.addressNotSet", "Address not set")}
                              </Typography>
                            </Box>
                          </Box>
                        }
                        disabled={!displayHolder?.address}
                      />

                      <FormControlLabel
                        value={TransactionLocation.RequestorLocation}
                        control={<Radio />}
                        label={
                          <Box sx={inlineOptionLabelSx}>
                            <YourPlaceIcon fontSize="small" color="action" />
                            <Box>
                              <Typography variant="body2">
                                {t("item.requestorAddress", "Your Address")}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {requestorAddress || t("user.addressNotSet", "Address not set")}
                              </Typography>
                            </Box>
                          </Box>
                        }
                        disabled={!requestorAddress}
                      />
                    </RadioGroup>

                    {(selectedLocation === TransactionLocation.HolderPublicExchangePoint ||
                      selectedLocation === TransactionLocation.RequestorPublicExchangePoint) && (
                        <Box sx={{ mt: 2, pl: 4 }}>
                          <FormControl fullWidth disabled={exchangePointsLoading}>
                            <InputLabel id="exchange-point-select-label">
                              {t("item.selectExchangePoint", "Select Exchange Point")}
                            </InputLabel>
                            <Select
                              labelId="exchange-point-select-label"
                              value={selectedExchangePointIndex}
                              label={t("item.selectExchangePoint", "Select Exchange Point")}
                              onChange={(event) => setSelectedExchangePointIndex(event.target.value as number)}
                            >
                              {exchangePointsLoading ? (
                                <MenuItem value="">
                                  <CircularProgress size={20} />
                                </MenuItem>
                              ) : (
                                exchangePointOptions.map((exchangePoint: User, index: number) => (
                                  <MenuItem key={exchangePoint.id} value={index}>
                                    <Box>
                                      <Typography variant="body2" sx={{ fontWeight: "medium" }}>
                                        {exchangePoint.nickname}
                                      </Typography>
                                      {exchangePoint.address && (
                                        <Typography variant="caption" color="text.secondary">
                                          {exchangePoint.address}
                                        </Typography>
                                      )}
                                    </Box>
                                  </MenuItem>
                                ))
                              )}
                            </Select>
                          </FormControl>
                        </Box>
                      )}
                  </FormControl>
                </Box>

                {/* Email preview (Issue #258). Shown in full for review; editing is
                the exception. Header (To, Subject) is kept apart from the
                message. Owner and holder appear here as recipients. */}
                <Paper sx={{ p: 2, mb: 1, overflowWrap: "anywhere" }} variant="outlined">
                  <Box
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      mb: 1.5,
                    }}
                  >
                    <Typography variant="subtitle1" component="h3" sx={{ fontWeight: "bold" }}>
                      {t("item.requestEmailTitle", "Your request email")}
                    </Typography>
                    {!editingDraft && (
                      <Button
                        size="small"
                        startIcon={<EditIcon sx={{ fontSize: 16 }} />}
                        onClick={() => setEditingDraft(true)}
                        sx={{ minWidth: 0, py: 0 }}
                      >
                        {t("item.editShort", "Edit")}
                      </Button>
                    )}
                  </Box>

                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "auto minmax(0, 1fr)",
                      columnGap: 1.5,
                      rowGap: 0.5,
                      typography: "body2",
                    }}
                  >
                    <Box sx={{ color: "text.secondary" }}>{t("item.emailTo", "To")}</Box>
                    <Box>
                      <Box component="span" sx={{ fontWeight: "bold", color: "primary.main" }}>
                        {recipients.ownerName}
                      </Box>{" "}
                      {recipients.holderName
                        ? t("item.roleOwnerShort", "(owner)")
                        : t("item.roleOwnerAndHolderShort", "(owner, has the book)")}
                      {recipients.holderName && (
                        <>
                          ,{" "}
                          <Box component="span" sx={{ fontWeight: "bold", color: "primary.main" }}>
                            {recipients.holderName}
                          </Box>{" "}
                          {t("item.roleHolderShort", "(holder)")}
                        </>
                      )}
                    </Box>
                    {!editingDraft && (
                      <>
                        <Box sx={{ color: "text.secondary" }}>{t("item.subject", "Subject")}</Box>
                        <Box>{draftSubject.trim() || defaultSubject}</Box>
                      </>
                    )}
                  </Box>

                  <Divider sx={{ my: 1.5 }} />

                  {editingDraft ? (
                    <Box>
                      <TextField
                        fullWidth
                        multiline
                        minRows={1}
                        label={t("item.subject", "Subject")}
                        value={draftSubject}
                        onChange={(e) => setDraftSubject(e.target.value)}
                        sx={{ mb: 2 }}
                      />
                      <TextField
                        fullWidth
                        multiline
                        minRows={5}
                        label={t("item.emailContent", "Email Content")}
                        value={draftEmailContent}
                        onChange={(e) => setDraftEmailContent(e.target.value)}
                      />
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: "block", mt: 1 }}
                      >
                        {t(
                          "item.requestEmailEditHint",
                          "These edits apply only to this request.",
                        )}
                      </Typography>
                      <Box sx={{ textAlign: "right", mt: 1 }}>
                        <Button size="small" onClick={() => setEditingDraft(false)}>
                          {t("item.doneEditingDraft", "Done editing")}
                        </Button>
                      </Box>
                    </Box>
                  ) : (
                    <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
                      {draftEmailContent.trim() || defaultEmailContent}
                    </Typography>
                  )}
                </Paper>

              </Box>
            }
          </DialogContent>

          {notice && (
            <Box sx={{ px: 3, pt: 2 }}>
              <Alert
                severity={noticeSeverity(notice)}
                action={
                  notice.kind === "verification" ? (
                    <Button
                      variant="outlined"
                      color="inherit"
                      size="small"
                      onClick={() => openEmailVerificationDialog("blocking")}
                      sx={{ whiteSpace: "nowrap", alignSelf: "center" }}
                    >
                      {t("item.requestVerifyEmailButton", "Verify email")}
                    </Button>
                  ) : undefined
                }
              >
                {notice.kind === "verification" &&
                  t(
                    "item.requestErrorVerification",
                    "Verify your email to send this request.",
                  )}
                {notice.kind === "verified" &&
                  t(
                    "item.requestVerifiedNowSend",
                    "Email verified. Press \"Send request\" to send it.",
                  )}
                {notice.kind === "capacity" &&
                  t(
                    "item.requestErrorCapacity",
                    "This book already has {{count}} requests waiting. Tap ♡ to save it to your booklist and check back later, or look for another book.",
                    { count: notice.count ?? 2 },
                  )}
                {notice.kind === "unavailable" &&
                  t(
                    "item.requestErrorUnavailable",
                    "This book can't be requested anymore. It may have been removed or changed.",
                  )}
                {notice.kind === "other" &&
                  t(
                    "item.requestErrorOther",
                    "We couldn't send your request. Check your connection and try again. Your message is kept.",
                  )}
              </Alert>
            </Box>
          )}
          {/* Inline confirmation: who gets emailed the moment they press send. */}
          <Box sx={{ px: 3, pt: 2 }}>
            <Alert
              severity="info"
              icon={<EmailIcon fontSize="inherit" />}
              sx={{ overflowWrap: "anywhere" }}
            >
              <BoldNames
                names={{ owner: recipients.ownerName, holder: recipients.holderName ?? "" }}
                text={
                  recipients.holderName
                    ? t(
                      "item.sendEmailsWho",
                      "Pressing Send request emails {{owner}} (owner) and {{holder}} (holder) now. You'll get a copy.",
                      { owner: nameMarker("owner"), holder: nameMarker("holder") },
                    )
                    : t(
                      "item.sendEmailsWhoSame",
                      "Pressing Send request emails {{owner}} now. They own this book and have it. You'll get a copy.",
                      { owner: nameMarker("owner") },
                    )
                }
              />
            </Alert>
          </Box>
          {!selectedPlaceIsUsable && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ px: 3, pt: 2 }}
            >
              {t("item.chooseMeetingPlaceHint", "Choose where to meet to send your request.")}
            </Typography>
          )}
          <DialogActions sx={{ p: 3 }}>
            <Button onClick={onClose} disabled={loading} size="large">
              {t("common.cancel", "Cancel")}
            </Button>
            <Button
              onClick={handleConfirmRequest}
              variant="contained"
              color="primary"
              disabled={loading || !selectedPlaceIsUsable}
              size="large"
              sx={{ minWidth: 120 }}
            >
              {loading ? (
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <CircularProgress size={20} />
                  <span>{t("item.requesting", "Requesting...")}</span>
                </Box>
              ) : (
                t("item.sendRequest", "Send request")
              )}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
};

export default RequestConfirmationDialog;

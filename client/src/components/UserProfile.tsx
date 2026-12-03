import React, { useState, useEffect } from "react";
import { useMutation, useQuery } from "@apollo/client";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_CONTENT_RATING,
  CONTENT_RATING_OPTIONS,
  CONTENT_RATING_CENSOR_THRESHOLD,
} from "../utils/contentRating";
import {
  Button,
  TextField,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Box,
  CircularProgress,
  Alert,
  Typography,
  FormControl,
  FormLabel,
  FormControlLabel,
  Checkbox,
  IconButton,
  List,
  ListItem,
  ListItemSecondaryAction,
  Divider,
  Select,
  MenuItem,
  InputLabel,
  Snackbar,
  Tooltip,
} from "@mui/material";
import {
  UpdateUserMutation,
  UpdateUserMutationVariables,
  CreateUserMutation,
  CreateUserMutationVariables,
  ContactMethodType,
  ContactMethod,
} from "../generated/graphql";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import { LocationOn as LocationIcon } from "@mui/icons-material";
import {
  UPDATE_USER_MUTATION,
  CREATE_USER_MUTATION,
  GET_EXCHANGE_POINTS,
} from "../hook/user";
import ContactMethods from "./ContactMethods";
import AddressLocationField, {
  type AddressLocationValidationState,
} from "./AddressLocationField";
import L from "leaflet";

// Create a custom icon using Leaflet's default marker
const customIcon = new L.Icon({
  iconUrl: "https://cdn-icons-png.flaticon.com/512/535/535239.png",
  iconSize: [41, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 23],
});

interface ExchangePoint {
  id: string;
  nickname: string;
  address: string;
  location: {
    latitude: number;
    longitude: number;
    geohash: string;
  };
}

interface ContactMethodForm {
  type: ContactMethodType;
  value: string;
  isPublic: boolean;
}

interface UserProfileProps {
  email?: string | null | undefined;
  onUserCreated?: (data: UpdateUserMutation | CreateUserMutation) => void;
  open?: boolean;
  onClose?: () => void;
  isCreateUser?: boolean;
  initialNickname?: string | undefined | null;
  initialAddress?: string | undefined | null;
  initialExchangePoints?: string[] | undefined | null;
  initialContactMethods?: ContactMethod[] | undefined | null; // Add initial contact methods
  initialVisibleContentRating?: number;
}

const UserProfile: React.FC<UserProfileProps> = ({
  email,
  onUserCreated,
  open = true,
  onClose,
  isCreateUser = false,
  initialNickname = "",
  initialAddress = "",
  initialExchangePoints = [],
  initialContactMethods = [],
  initialVisibleContentRating = DEFAULT_CONTENT_RATING,
}) => {
  const { t } = useTranslation();
  const [internalOpen, setInternalOpen] = useState(open);
  const [address, setAddress] = useState(initialAddress || "");
  const [nickname, setNickname] = useState(initialNickname || "");
  const [selectedExchangePoints, setSelectedExchangePoints] = useState<
    string[]
  >(initialExchangePoints || []);
  const [contactMethods, setContactMethods] = useState<ContactMethodForm[]>(
    initialContactMethods?.map((cm) => ({
      type: cm.type,
      value: cm.value,
      isPublic: cm.isPublic,
    })) || [],
  );
  const [visibleContentRating, setVisibleContentRating] = useState<number>(
    initialVisibleContentRating ?? DEFAULT_CONTENT_RATING,
  );
  const [mapDialogOpen, setMapDialogOpen] = useState(false);
  const [selectedPointForMap, setSelectedPointForMap] =
    useState<ExchangePoint | null>(null);
  const [addressValidation, setAddressValidation] =
    useState<AddressLocationValidationState>({
      isDirty: false,
      isResolving: false,
      isResolved: false,
      hasError: false,
    });
  const [showSuccessSnackbar, setShowSuccessSnackbar] = useState(false);
  const [showErrorSnackbar, setShowErrorSnackbar] = useState(false);
  const [snackbarErrorMsg, setSnackbarErrorMsg] = useState<string | null>(null);

  // Query for exchange points
  const { data: exchangePointsData, loading: exchangePointsLoading } = useQuery(
    GET_EXCHANGE_POINTS,
    {
      variables: { limit: 50, offset: 0 },
      skip: isCreateUser,
    },
  );

  // Update mutation
  const [
    updateUser,
    { loading: updateLoading, error: updateError },
  ] = useMutation<UpdateUserMutation, UpdateUserMutationVariables>(
    UPDATE_USER_MUTATION,
    {
      onCompleted: (data) => {
        setShowSuccessSnackbar(true);
        if (onUserCreated) onUserCreated(data);
        setInternalOpen(false);
        resetForm();
      },
      onError: (err) => {
        setSnackbarErrorMsg(err.message);
        setShowErrorSnackbar(true);
      },
    },
  );

  // Create mutation
  const [
    createUser,
    { loading: createLoading, error: createError },
  ] = useMutation<CreateUserMutation, CreateUserMutationVariables>(
    CREATE_USER_MUTATION,
    {
      onCompleted: (data) => {
        setShowSuccessSnackbar(true);
        if (onUserCreated) onUserCreated(data);
        setInternalOpen(false);
        resetForm();
      },
      onError: (err) => {
        setSnackbarErrorMsg(err.message);
        setShowErrorSnackbar(true);
      },
    },
  );

  const loading = isCreateUser ? createLoading : updateLoading;
  const mutationError = isCreateUser ? createError : updateError;

  const handleClose = () => {
    setInternalOpen(false);
    onClose?.();
  };

  const resetForm = () => {
    setAddress(initialAddress || "");
    setNickname(initialNickname || "");
    setSelectedExchangePoints(initialExchangePoints || []);
    setContactMethods(
      initialContactMethods?.map((cm) => ({
        type: cm.type,
        value: cm.value,
        isPublic: cm.isPublic,
      })) || [],
    );
    setVisibleContentRating(
      initialVisibleContentRating ?? DEFAULT_CONTENT_RATING,
    );
    setAddressValidation({
      isDirty: false,
      isResolving: false,
      isResolved: false,
      hasError: false,
    });
  };

  const handleCloseSuccessSnackbar = () => {
    setShowSuccessSnackbar(false);
    onClose?.();
  };

  const handleCloseErrorSnackbar = () => {
    setShowErrorSnackbar(false);
  };

  // Update internal state when props change
  useEffect(() => {
    setInternalOpen(open);
  }, [open]);

  useEffect(() => {
    setAddress(initialAddress || "");
    setNickname(initialNickname || "");
  }, [initialAddress, initialNickname]);

  const handleExchangePointToggle = (pointId: string) => {
    setSelectedExchangePoints((prev) => {
      if (prev.includes(pointId)) {
        return prev.filter((id) => id !== pointId);
      } else {
        return [...prev, pointId];
      }
    });
  };

  const handleShowMap = (point: ExchangePoint) => {
    setSelectedPointForMap(point);
    setMapDialogOpen(true);
  };

  const handleContactMethodsChange = (methods: ContactMethodForm[]) => {
    setContactMethods(methods);
  };

  // UPDATE submit disabled logic
  const submitDisabled =
    loading ||
    nickname.trim() === "" ||
    address.trim() === "" ||
    addressValidation.isResolving ||
    // If address changed, require successful geocode
    (addressValidation.isDirty && !addressValidation.isResolved) ||
    // If backend failed to resolve
    addressValidation.hasError;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const variables = {
      email: email || "",
      address: address.trim(),
      nickname: nickname,
      visibleContentRating,
      ...(isCreateUser
        ? {}
        : {
          exchangePoints: selectedExchangePoints,
          contactMethods: contactMethods.map((cm) => ({
            type: cm.type,
            value: cm.value.trim(),
            isPublic: cm.isPublic,
          })),
        }),
    };

    if (isCreateUser) {
      createUser({ variables });
    } else {
      updateUser({ variables });
    }
  };

  return (
    <Box>
      <Dialog open={internalOpen} onClose={handleClose} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ textAlign: "center" }}>
          {isCreateUser
            ? t("auth.createProfile")
            : t("userProfile.exchangeInformation", "Exchange Information")}
        </DialogTitle>
        <form onSubmit={handleSubmit}>
          <DialogContent>
            <TextField
              label={t("userProfile.nickname")}
              type="text"
              fullWidth
              margin="normal"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              required
            />

            <Box sx={{ mt: 1 }}>
              <AddressLocationField
                value={address}
                onChange={setAddress}
                initialValue={initialAddress || ""}
                label={t("user.exchangeAddress", "Exchange address")}
                placeholder={t(
                  "userProfile.exchangeAddressPlaceholder",
                  "e.g. Eastwood, Ashfield, Hurstville",
                )}
                helperText={t(
                  "userProfile.exchangeAddressHelper",
                  "Enter your preferred location. This helps you and the other member agree on a convenient spot to meet.",
                )}
                notFoundMessage={t(
                  "userProfile.locationNotFound",
                  "Could not find location for the address.",
                )}
                geocodeErrorMessage={t(
                  "userProfile.geocodeError",
                  "Failed to resolve address location",
                )}
                required
                resolveOnBlur
                resolvedTitle={t("userProfile.currentAddress", "Current address")}
                mapHeight={300}
                onValidationChange={setAddressValidation}
              />
            </Box>

            {/* Contact Methods Section - Only show for update user */}
            {!isCreateUser && (
              <Box sx={{ mt: 3 }}>
                <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 700 }}>
                  {t("user.meetupContact", "Meetup contact")}
                  <Typography
                    component="span"
                    variant="body2"
                    color="text.secondary"
                  >
                    {" "}
                    {t("common.optional", "(optional)")}
                  </Typography>
                </Typography>

                <Box
                  sx={{
                    border: "1px solid",
                    borderColor: "divider",
                    borderRadius: 2,
                    p: 1.5,
                    bgcolor: "background.paper",
                  }}
                >
                  <ContactMethods
                    contactMethods={contactMethods}
                    onContactMethodsChange={handleContactMethodsChange}
                    readOnly={false}
                    showTitle={false}
                    showAddButton={true}
                    addButtonLabel={t(
                      "userProfile.contactMethods.addCompact",
                      "+ Add contact method",
                    )}
                    addButtonSx={{
                      borderStyle: "dashed",
                      textTransform: "none",
                    }}
                    maxHeight={240}
                  />
                </Box>

                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ mt: 1 }}
                >
                  {t(
                    "userProfile.contactMethods.compactHelper",
                    "Use this for easier contact when meeting up to exchange. New entries default to private.",
                  )}
                </Typography>
              </Box>
            )}

            {/* Exchange Points Section - Only show for update user */}
            {!isCreateUser && (
              <Box sx={{ mt: 3 }}>
                <Divider sx={{ mb: 2 }} />
                <FormControl component="fieldset" fullWidth>
                  <FormLabel component="legend">
                    <Typography variant="h6">
                      {t("userProfile.exchangePoints", "Exchange Points")}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {t(
                        "userProfile.exchangePointsHelper",
                        "Select exchange points where you can meet for item handovers",
                      )}
                    </Typography>
                  </FormLabel>

                  {exchangePointsLoading && (
                    <Box sx={{ display: "flex", alignItems: "center", mt: 2 }}>
                      <CircularProgress size={16} sx={{ mr: 1 }} />
                      <Typography variant="body2" color="text.secondary">
                        {t(
                          "userProfile.loadingExchangePoints",
                          "Loading exchange points...",
                        )}
                      </Typography>
                    </Box>
                  )}

                  {exchangePointsData?.exchangePoints && (
                    <List sx={{ maxHeight: 300, overflow: "auto", mt: 1 }}>
                      {exchangePointsData.exchangePoints.map(
                        (point: ExchangePoint) => (
                          <ListItem key={point.id} dense>
                            <FormControlLabel
                              control={
                                <Checkbox
                                  checked={selectedExchangePoints.includes(
                                    point.id,
                                  )}
                                  onChange={() =>
                                    handleExchangePointToggle(point.id)
                                  }
                                />
                              }
                              label={
                                <Box>
                                  <Typography
                                    variant="body2"
                                    fontWeight="medium"
                                  >
                                    {point.nickname}
                                  </Typography>
                                  <Typography
                                    variant="caption"
                                    color="text.secondary"
                                  >
                                    {point.address}
                                  </Typography>
                                </Box>
                              }
                              sx={{ flexGrow: 1 }}
                            />
                            <ListItemSecondaryAction>
                              <IconButton
                                edge="end"
                                aria-label="view on map"
                                onClick={() => handleShowMap(point)}
                                size="small"
                              >
                                <LocationIcon />
                              </IconButton>
                            </ListItemSecondaryAction>
                          </ListItem>
                        ),
                      )}
                    </List>
                  )}

                  {selectedExchangePoints.length > 0 && (
                    <Typography variant="body2" color="primary" sx={{ mt: 1 }}>
                      {t(
                        "userProfile.selectedPoints",
                        "{{count}} exchange point(s) selected",
                        {
                          count: selectedExchangePoints.length,
                        },
                      )}
                    </Typography>
                  )}
                </FormControl>
              </Box>
            )}

            {/* Visible Content Rating */}
            {!isCreateUser && (
              <Box sx={{ mt: 2 }}>
                <FormControl fullWidth>
                  <InputLabel id="visible-content-rating-label">
                    {t("contentRating.visibleRating", "Content filter")}
                  </InputLabel>
                  <Select
                    labelId="visible-content-rating-label"
                    value={visibleContentRating}
                    label={t("contentRating.visibleRating", "Content filter")}
                    onChange={(e) =>
                      setVisibleContentRating(Number(e.target.value))
                    }
                  >
                    {CONTENT_RATING_OPTIONS.filter(
                      (opt) => opt.value <= CONTENT_RATING_CENSOR_THRESHOLD,
                    ).map((opt) => (
                      <MenuItem key={opt.value} value={opt.value}>
                        {t(opt.labelKey, opt.labelKey)}
                      </MenuItem>
                    ))}
                  </Select>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ mt: 0.5 }}
                  >
                    {t(
                      "contentRating.visibleRatingHelper",
                      "Items with a higher rating will be hidden from your feed.",
                    )}
                  </Typography>
                </FormControl>
              </Box>
            )}
          </DialogContent>

          {mutationError && (
            <Alert severity="error" sx={{ mx: 3, mb: 2 }}>
              {mutationError.message}
            </Alert>
          )}

          {loading && (
            <Box sx={{ display: "flex", justifyContent: "center", my: 2 }}>
              <CircularProgress />
            </Box>
          )}

          <DialogActions
            sx={{
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 1,
              p: 3,
            }}
          >
            <Button
              type="submit"
              variant="contained"
              fullWidth
              disabled={submitDisabled}
              sx={{
                textTransform: "none",
                fontWeight: 700,
              }}
            >
              {loading
                ? isCreateUser
                  ? t("common.creating")
                  : t("common.updating")
                : isCreateUser
                  ? t("auth.createProfile")
                  : t("common.saveChanges", "Save changes")}
            </Button>
            {isCreateUser && (
              <Button
                onClick={handleClose}
                variant="outlined"
                fullWidth
                disabled={loading}
              >
                {t("auth.cancel")}
              </Button>
            )}
          </DialogActions>
        </form>
      </Dialog>

      {/* Exchange Point Map Dialog */}
      <Dialog
        open={mapDialogOpen}
        onClose={() => setMapDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{selectedPointForMap?.nickname}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {selectedPointForMap?.address}
          </Typography>
          {selectedPointForMap && (
            <Box sx={{ height: 400 }}>
              <MapContainer
                center={[
                  selectedPointForMap.location.latitude,
                  selectedPointForMap.location.longitude,
                ]}
                zoom={15}
                style={{ height: "100%", width: "100%" }}
              >
                <TileLayer
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  attribution='&copy; <a href="http://osm.org/copyright">OpenStreetMap</a> contributors'
                />
                <Marker
                  position={[
                    selectedPointForMap.location.latitude,
                    selectedPointForMap.location.longitude,
                  ]}
                  icon={customIcon}
                >
                  <Popup>
                    <strong>{selectedPointForMap.nickname}</strong>
                    <br />
                    {selectedPointForMap.address}
                  </Popup>
                </Marker>
              </MapContainer>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMapDialogOpen(false)}>
            {t("common.close")}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={showSuccessSnackbar}
        autoHideDuration={4000}
        onClose={handleCloseSuccessSnackbar}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={handleCloseSuccessSnackbar}
          severity="success"
          sx={{ width: "100%" }}
        >
          {isCreateUser
            ? t("userProfile.createSuccess")
            : t("userProfile.updateSuccess")}
        </Alert>
      </Snackbar>

      <Snackbar
        open={showErrorSnackbar}
        autoHideDuration={6000}
        onClose={handleCloseErrorSnackbar}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={handleCloseErrorSnackbar}
          severity="error"
          sx={{ width: "100%" }}
        >
          {snackbarErrorMsg}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default UserProfile;

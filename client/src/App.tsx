import React, { useEffect, useState, useRef } from "react";
import { useQuery, gql } from "@apollo/client";
import { User as fireUser } from "firebase/auth";
import { User, HostConfig } from "./generated/graphql";
import { createRouter } from "./Router";
import { RouterProvider } from "react-router";
import SplashScreen from "./components/SplashScreen";
import { Box } from "@mui/material";
import { PageLoader } from "./components/LoadingState";
import { getCookie, setCookie } from "./utils/cookies";
import { semanticTokens } from "./styles/semanticTokens";
import { EMAIL_VERIFICATION_COMPLETED_EVENT } from "./utils/emailVerification";
import JSZip from "jszip";

const ME_QUERY = gql`
  query Me {
    me {
      address
      createdAt
      email
      id
      isVerified
      isActive
      role
      exchangePoints
      nickname
      visibleContentRating
      location {
        latitude
        longitude
      }
    }
  }
`;

const HostConfigQuery = gql`
  query HostConfig {
    hostConfig {
      aboutUsText
      chatLink
      splashScreenImageUrl
      splashScreenText
      itemShareMessageTemplates
      requestEmailTemplate {
        subject
        content
      }
      itemIndexJsonUrl
      itemIndexLastBuildTime
    }
  }
`;

const TitleCacheKey = "itemIndexJsonUrl";

interface AppProps {
  user: fireUser | null;
  onSignOut: () => Promise<void>;
}

const App: React.FC<AppProps> = ({ user, onSignOut }) => {
  const meOutput = useQuery<{ me: User }>(ME_QUERY, {
    skip: !user,
    fetchPolicy: "cache-first",
  });
  const hostConfigOutput = useQuery<{ hostConfig: HostConfig }>(
    HostConfigQuery,
    {
      fetchPolicy: "cache-first",
    },
  );
  const [initialPath, setInitialPath] = useState<string | null>(null);
  const previousUserIdRef = useRef<string | null>(null);
  const [showSplash, setShowSplash] = useState(false); // Changed to false by default
  const [splashCompleted, setSplashCompleted] = useState(false);
  const [isTitleCacheLoaded, setIsTitleCacheLoaded] = useState<boolean>(false);
  // Check if splash screen should be shown based on cookie
  useEffect(() => {
    const splashCookie = getCookie("book_guide_splash_shown");
    console.log("Splash cookie:", splashCookie);
    const shouldShowSplash = !splashCookie;
    setShowSplash(shouldShowSplash);
  }, []);

  // Refetch ME_QUERY when user changes
  useEffect(() => {
    const currentUserId = user?.uid || null;
    const previousUserId = previousUserIdRef.current;

    if (currentUserId && currentUserId !== previousUserId) {
      console.log("User changed, refetching ME_QUERY", {
        previous: previousUserId,
        current: currentUserId,
      });

      const timeoutId = setTimeout(() => {
        meOutput.refetch().catch((error) => {
          console.error("Error refetching ME_QUERY:", error);
        });
        hostConfigOutput.refetch().catch((error) => {
          console.error("Error refetching HostConfigQuery:", error);
        });
      }, 100);

      return () => clearTimeout(timeoutId);
    } else if (!currentUserId && previousUserId) {
      console.log("User logged out");
    }

    previousUserIdRef.current = currentUserId;
  }, [user?.uid, meOutput, hostConfigOutput]);

  useEffect(() => {
    const handleVerificationCompleted = () => {
      meOutput.refetch().catch((error) => {
        console.error("Error refetching ME_QUERY after email verification:", error);
      });
    };

    window.addEventListener(
      EMAIL_VERIFICATION_COMPLETED_EVENT,
      handleVerificationCompleted,
    );

    return () =>
      window.removeEventListener(
        EMAIL_VERIFICATION_COMPLETED_EVENT,
        handleVerificationCompleted,
      );
  }, [meOutput]);

  // Handle sessionStorage redirects on component mount
  useEffect(() => {
    const viewItemId = sessionStorage.getItem("viewItemId");
    const viewUserId = sessionStorage.getItem("viewUserId");
    const viewNewsId = sessionStorage.getItem("viewNewsId");
    const viewTransactionId = sessionStorage.getItem("viewTransactionId");
    const redirectPath = sessionStorage.getItem("redirectPath");

    if (viewItemId) {
      setInitialPath(`/item/${viewItemId}`);
      sessionStorage.removeItem("viewItemId");
    } else if (viewUserId) {
      setInitialPath(`/user/${viewUserId}`);
      sessionStorage.removeItem("viewUserId");
    } else if (viewTransactionId) {
      setInitialPath(`/transaction/${viewTransactionId}`);
      sessionStorage.removeItem("viewTransactionId");
    } else if (viewNewsId) {
      setInitialPath(`/news/${viewNewsId}`);
      sessionStorage.removeItem("viewNewsId");
    } else if (redirectPath) {
      setInitialPath(redirectPath);
      sessionStorage.removeItem("redirectPath");
    }
  }, []);

  const handleSplashComplete = () => {
    setSplashCompleted(true);
    setShowSplash(false);
    // Set cookie to expire in 14 days (2 weeks)
    setCookie("book_guide_splash_shown", "true", {
      expires: 14,
      path: "/",
      sameSite: "Lax",
    });
  };

  const router = createRouter(
    user?.email,
    user?.emailVerified,
    meOutput?.data?.me,
    hostConfigOutput?.data?.hostConfig,
    onSignOut,
  );

  // Show splash screen until HostConfig is loaded and minimum time has passed
  if (
    showSplash &&
    !splashCompleted &&
    !hostConfigOutput.loading &&
    hostConfigOutput.data?.hostConfig
  ) {
    return (
      <SplashScreen
        text={hostConfigOutput.data.hostConfig.splashScreenText}
        image={hostConfigOutput.data.hostConfig.splashScreenImageUrl}
        onComplete={handleSplashComplete}
        minDisplayTime={10000} // 10 seconds
      />
    );
  }

  // Show loading spinner while waiting for initial data
  if (hostConfigOutput.loading || (user && meOutput.loading)) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: `linear-gradient(135deg, ${semanticTokens.color.brandPrimary} 0%, ${semanticTokens.color.brandAccent} 100%)`,
        }}
      >
        <PageLoader
          size={60}
          minHeight={0}
          message="Loading..."
        />
      </Box>
    );
  }

  if (
    hostConfigOutput.data?.hostConfig?.itemIndexJsonUrl &&
    !isTitleCacheLoaded
  ) {
    // 1. Get local version
    const localDataJson = localStorage.getItem(TitleCacheKey);
    let lastBuildTime = Date.UTC(1970, 0, 1); // Default to epoch start

    if (localDataJson) {
      const parsed = JSON.parse(localDataJson);
      lastBuildTime = Date.parse(parsed.lastBuildTime);
      console.log("Loaded local item index JSON:", parsed);
    }

    console.log(
      `Comparing lastBuildTime: local=${lastBuildTime}, remote=${Date.parse(
        hostConfigOutput.data.hostConfig.itemIndexLastBuildTime,
      )}`,
    );
    if (
      Date.parse(hostConfigOutput.data?.hostConfig?.itemIndexLastBuildTime) >
      lastBuildTime
    ) {
      // 2. Fetch remote file
      fetch(hostConfigOutput.data.hostConfig.itemIndexJsonUrl).then(
        async (response) => {
          if (!response.ok) {
            console.error(
              `Failed to fetch remote item index JSON. Status: ${response.status}`,
            );
            setIsTitleCacheLoaded(true);
            return;
          }

          // For browser environments, use JSZip
          const zipBlob = await response.blob();
          const zip = new JSZip();
          const zipContent = await zip.loadAsync(zipBlob);

          // Assuming the JSON file is named 'data.json' inside the zip
          const jsonFile = zipContent.file("data.json");
          if (!jsonFile) {
            console.error("Expected 'data.json' not found in zip archive.");
            setIsTitleCacheLoaded(true);
            return;
          }

          const remoteDataJson = await jsonFile.async("text");
          const remoteData = JSON.parse(remoteDataJson);

          console.log(
            "Fetched and extracted remote item index JSON:",
            remoteData,
          );

          // Compare versions and update cache as before
          console.log(
            `Comparing lastBuildTime: local=${lastBuildTime}, remote=${Date.parse(remoteData.lastBuildTime)}`,
          );
          if (Date.parse(remoteData.lastBuildTime) > lastBuildTime) {
            console.log("Updating cache...");
            localStorage.setItem(TitleCacheKey, JSON.stringify(remoteData));
          }
          setIsTitleCacheLoaded(true);
        },
      );
    }
  }

  return <RouterProvider router={router} />;
};

export default App;

import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { CanonicalDestination } from '../api/destinations';
import { ApiError } from '../api/request';
import { createTrip, getTripOptions, type TripOptions } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { AppHeader } from '../components/AppHeader';
import { DestinationAutocomplete } from '../components/DestinationAutocomplete';
import { HotelAutocomplete, type SelectedHotel } from '../components/HotelAutocomplete';
import {
  CalendarIcon,
  CheckIcon,
  ChevronLeftIcon,
  HeartIcon,
  HomeIcon,
  LandmarkIcon,
  MoonIcon,
  MountainIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SofaIcon,
  SparklesIcon,
  TagIcon,
  UserIcon,
  UsersIcon,
  UtensilsIcon,
} from '../components/icons/Icons';
import { Chip, ChoiceCard } from '../components/wizard/Choice';
import { WizardDestination } from '../components/wizard/WizardDestination';
import { WizardShell } from '../components/wizard/WizardShell';
import { interestLabel, purposeLabel } from '../i18n/trip-labels';
import { JUST_CREATED_STATE } from '../utils/build-schedule';
import {
  checkDestination,
  DESTINATION_TEXTS,
  hotelSearchCenter,
  isDestinationChange,
} from '../utils/destination-form';
import type { TripForImage } from '../utils/destination-image';
import {
  advanceTarget,
  backAction,
  buildTripBody,
  checkDates,
  destinationKey,
  chipClosesCard,
  type DiscoverCard,
  discoverCards,
  EMPTY_DRAFT,
  isCardSelected,
  isWho,
  morePurposes,
  NOTES_COUNTER_FROM,
  NOTES_MAX_LENGTH,
  parseStep,
  resolveStep,
  selectWho,
  shortList,
  summaryDates,
  showsChips,
  toggleCard,
  toggleKey,
  type WhoPurpose,
  WHO_LABELS,
  WHO_PURPOSES,
  whoOf,
  tripLength,
  tripLengthText,
  type DatesCheck,
  type WizardDraft,
  type WizardHistoryState,
  type WizardProgress,
  type WizardStep,
  WIZARD_TEXTS,
} from '../utils/trip-wizard';
import {
  clearWizard,
  filterDraft,
  hasChoices,
  loadWizard,
  saveWizard,
} from '../utils/wizard-draft';
import './TripWizardPage.css';

type FieldError = Extract<DatesCheck, { ok: false }>;

type OptionsState =
  { status: 'loading' } | { status: 'ready'; options: TripOptions } | { status: 'error' };

type SummaryRow = { step: WizardStep; label: string; value: string };

const WHO_ICONS: Record<WhoPurpose, ReactNode> = {
  couples_getaway: <HeartIcon size={24} />,
  family: <HomeIcon size={24} />,
  friends: <UsersIcon size={24} />,
  solo: <UserIcon size={24} />,
};

const CARD_ICONS: Record<string, ReactNode> = {
  food: <UtensilsIcon size={22} />,
  culture: <LandmarkIcon size={22} />,
  nature: <MountainIcon size={22} />,
  shopping: <TagIcon size={22} />,
  nightlife: <MoonIcon size={22} />,
  rest: <SofaIcon size={22} />,
  attractions: <SparklesIcon size={22} />,
};

/**
 * /trips/new as a guided wizard (5 steps). The step is in the address (?step=2), so the
 * browser's back goes to the previous step. An address that skips a step with missing
 * required data opens that step instead, and "המשך" then returns to where the user was.
 */
export function TripWizardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const requested = parseStep(searchParams.get('step'));

  // The choices kept in this tab's sessionStorage (no city or hotel), read once.
  const [saved] = useState(() => loadWizard());
  const [draft, setDraft] = useState<WizardDraft>(saved?.draft ?? EMPTY_DRAFT);
  // Restored after a refresh: step 1 asks for the city again (it is never stored).
  const [restored, setRestored] = useState(() => saved !== null);
  const [confirming, setConfirming] = useState<'cancel' | 'restart' | null>(null);
  const confirmTriggerRef = useRef<HTMLElement | null>(null);
  // The city picked from the list (Google data: kept in memory only, never saved locally).
  const [destination, setDestination] = useState<CanonicalDestination | null>(null);
  const [cityText, setCityText] = useState('');
  const [countryText, setCountryText] = useState('');
  const [searchUnavailable, setSearchUnavailable] = useState(false);
  const [cityError, setCityError] = useState<string | null>(null);
  const [datesError, setDatesError] = useState<FieldError | null>(null);
  const [whoError, setWhoError] = useState<string | null>(null);
  const firstWhoRef = useRef<HTMLInputElement>(null);

  // The hotel (Google data: memory only). `pickedHotel` is null for a typed name.
  const [hotelName, setHotelName] = useState('');
  const [pickedHotel, setPickedHotel] = useState<SelectedHotel | null>(null);
  const [hotelAddress, setHotelAddress] = useState('');
  const [hotelError, setHotelError] = useState<string | null>(null);
  // Why the hotel was cleared (another city, or its pick did not finish), shown on step 5.
  const [hotelNotice, setHotelNotice] = useState<string | null>(null);
  // A picked hotel's details are loading: no place id or coordinates yet, so no saving.
  const [hotelLoading, setHotelLoading] = useState(false);
  // The city the hotel was entered for (destinationKey): another city clears it.
  const hotelCityRef = useRef<string | undefined>(undefined);

  // Saving: the ref blocks a second request before the next render (double click, Enter).
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Saved or left: the draft is gone and must not be written again.
  const doneRef = useRef(false);

  // The purposes and interests: one request for the whole wizard (again only on "נסו שוב").
  const { token, logout } = useAuth();
  const [optionsState, setOptionsState] = useState<OptionsState>({ status: 'loading' });
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    getTripOptions(token, { signal: controller.signal })
      .then((options) => {
        setOptionsState({ status: 'ready', options });
        // A restored draft keeps only what the server still offers.
        setDraft((current) => filterDraft(current, options));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setOptionsState({ status: 'error' });
      });
    return () => controller.abort();
  }, [token, logout, optionsAttempt]);

  function retryOptions() {
    setWhoError(null);
    setOptionsState({ status: 'loading' });
    setOptionsAttempt((n) => n + 1);
  }
  // The step the user was on before a redirect to a step with missing data (read in handlers).
  // After a refresh it starts as the saved step: picking the city again goes back there.
  const resumeRef = useRef<{ step: WizardStep; state: unknown } | null>(
    saved && saved.step > 1 ? { step: saved.step, state: null } : null,
  );

  const cityCheck = checkDestination({
    text: cityText,
    country: countryText,
    picked: destination,
    fallback: searchUnavailable,
  });
  const progress: WizardProgress = {
    draft,
    hasDestination: cityCheck.ok,
    hasHotel: hotelName.trim() !== '',
  };
  const step = resolveStep(requested, progress);

  // On any step change: a confirm (it belongs to the step it was opened on) closes, and a
  // hotel picked from the list whose details were still loading is dropped (its request is
  // cancelled with the field), so it never stays as a name-only hotel without a word.
  const [shownStep, setShownStep] = useState(step);
  if (shownStep !== step) {
    setShownStep(step);
    setConfirming(null);
    if (hotelLoading) {
      clearHotel();
      setHotelLoading(false);
      setHotelNotice(WIZARD_TEXTS.hotelInterrupted);
    }
  }

  // The address always names the step shown. A step that was skipped over is remembered.
  useEffect(() => {
    if (requested === step) return;
    if (requested && requested > step && (resumeRef.current?.step ?? 0) <= requested) {
      resumeRef.current = { step: requested, state: location.state };
    }
    navigate({ search: `?step=${step}` }, { replace: true, state: null });
  }, [requested, step, navigate, location.state]);

  // Every change is kept for a refresh, with the step the user was really on. Not cleared on
  // unmount (StrictMode unmounts once on load): only on save, cancel, restart and logout.
  useEffect(() => {
    if (doneRef.current) return;
    saveWizard({ step: resumeRef.current?.step ?? step, draft });
  }, [draft, step]);

  // Step 1 moves on by itself after a pick only when it opened without a city.
  const autoAdvanceRef = useRef(true);
  useEffect(() => {
    if (step === 1) autoAdvanceRef.current = destination === null;
    // Only on entering step 1.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function goTo(target: { step: WizardStep; replace: boolean }) {
    const resume = resumeRef.current;
    if (target.replace && resume && target.step === resume.step) {
      // Back where the user was: the entry gets its old state, so the history is as before.
      navigate({ search: `?step=${target.step}` }, { replace: true, state: resume.state });
      resumeRef.current = null;
      return;
    }
    const state: WizardHistoryState = { wizardStep: target.step, from: step };
    navigate({ search: `?step=${target.step}` }, { replace: target.replace, state });
  }

  function advance(over: Partial<WizardProgress> = {}) {
    goTo(advanceTarget(step, resumeRef.current?.step ?? null, { ...progress, ...over }));
  }

  function handleBack() {
    const action = backAction(step, location.state);
    if (action.kind === 'exit') askToConfirm('cancel');
    else if (action.kind === 'pop') navigate(-1);
    else navigate({ search: `?step=${action.step}` }, { replace: true, state: null });
  }

  /** "ביטול" and "התחלה מחדש": a short confirm first, if anything was chosen. */
  function askToConfirm(kind: 'cancel' | 'restart') {
    const chosen =
      hasChoices(draft) ||
      destination !== null ||
      cityText.trim() !== '' ||
      hotelName.trim() !== '';
    if (!chosen) {
      if (kind === 'cancel') leave();
      else restart();
      return;
    }
    confirmTriggerRef.current = document.activeElement as HTMLElement | null;
    setConfirming(kind);
  }

  function dismissConfirm() {
    setConfirming(null);
    confirmTriggerRef.current?.focus();
  }

  function leave() {
    doneRef.current = true;
    clearWizard();
    navigate('/');
  }

  function restart() {
    clearWizard();
    setConfirming(null);
    setRestored(false);
    setDraft(EMPTY_DRAFT);
    setDestination(null);
    setCityText('');
    setCountryText('');
    setCityError(null);
    setDatesError(null);
    setWhoError(null);
    clearHotel();
    setHotelNotice(null);
    setSaveError(null);
    hotelCityRef.current = undefined;
    resumeRef.current = null;
    autoAdvanceRef.current = true;
    document.getElementById('wizard-city')?.focus();
  }

  function clearHotel() {
    setHotelName('');
    setPickedHotel(null);
    setHotelAddress('');
    setHotelError(null);
  }

  function update(patch: Partial<WizardDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setDatesError(null);
  }

  function handleDestinationPick(picked: CanonicalDestination | null) {
    setDestination(picked);
    if (!picked) return;
    setCountryText(picked.countryHe);
    setCityError(null);
    setRestored(false);
    clearHotelOfOtherCity(
      destinationKey({
        destinationCity: picked.cityHe,
        destinationCountry: picked.countryHe,
        destinationPlaceId: picked.placeId,
      }),
    );
    if (autoAdvanceRef.current) {
      autoAdvanceRef.current = false;
      advance({ hasDestination: true });
    }
  }

  function nextFromCity() {
    if (!cityCheck.ok) {
      setCityError(cityCheck.message);
      document.getElementById(countryMissing() ? 'wizard-country' : 'wizard-city')?.focus();
      return;
    }
    setRestored(false);
    // A typed city (search unavailable) is never "picked": it is compared on leaving step 1.
    if (cityCheck.mode !== 'unchanged') clearHotelOfOtherCity(destinationKey(cityCheck.body));
    advance();
  }

  /** The hotel was entered for another city: clear it, and say so on step 5. */
  function clearHotelOfOtherCity(cityKey: string | undefined) {
    if (!cityKey || !hotelName.trim() || !isDestinationChange(hotelCityRef.current, cityKey)) {
      return;
    }
    clearHotel();
    hotelCityRef.current = undefined;
    setHotelNotice(DESTINATION_TEXTS.hotelCleared);
  }

  /** The city the hotel is entered for (step 5 always has one). */
  function currentCityKey() {
    return cityCheck.ok && cityCheck.mode !== 'unchanged'
      ? destinationKey(cityCheck.body)
      : undefined;
  }

  function countryMissing() {
    return searchUnavailable && !destination && cityText.trim() !== '' && !countryText.trim();
  }

  function nextFromDates() {
    const check = checkDates(draft);
    if (!check.ok) {
      setDatesError(check);
      document.getElementById(`wizard-${check.field}`)?.focus();
      return;
    }
    advance();
  }

  function nextFromWho() {
    if (!whoOf(draft.purposes)) {
      setWhoError(WIZARD_TEXTS.whoRequired);
      firstWhoRef.current?.focus();
      return;
    }
    advance();
  }

  /** From the summary: edit one step; "המשך" there comes straight back here. */
  function editStep(target: WizardStep) {
    resumeRef.current = { step: 5, state: location.state };
    navigate({ search: `?step=${target}` }, { replace: true, state: null });
  }

  async function save() {
    // Also blocks Enter while a picked hotel's details load.
    if (savingRef.current || hotelLoading || !token) return;
    // Every step again: a step missing data opens (and "המשך" there returns here).
    const missing = resolveStep(5, progress);
    if (missing < 5) {
      resumeRef.current = { step: 5, state: location.state };
      navigate({ search: `?step=${missing}` }, { replace: true, state: null });
      return;
    }
    if (!hotelName.trim()) {
      setHotelError(WIZARD_TEXTS.hotelRequired);
      document.getElementById('wizard-hotel')?.focus();
      return;
    }
    if (!cityCheck.ok || cityCheck.mode === 'unchanged') return;

    const body = buildTripBody({
      destination: cityCheck.body,
      hotelName,
      pickedHotel,
      hotelAddress,
      draft,
    });
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const trip = await createTrip(token, body);
      doneRef.current = true;
      clearWizard();
      // Replace: "back" from the trip does not land on a filled step 5 that could save it again.
      navigate(`/trips/${trip._id}`, { replace: true, state: JUST_CREATED_STATE });
    } catch (err) {
      savingRef.current = false;
      setSaving(false);
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setSaveError(WIZARD_TEXTS.saveFailed);
    }
  }

  const city = destination?.cityHe ?? cityText.trim();
  const country = destination?.countryHe ?? countryText.trim();
  const imageTrip: TripForImage | null = destination
    ? {
        destinationCity: destination.cityHe,
        destinationCountry: destination.countryHe,
        destinationCityHe: destination.cityHe,
        destinationCountryHe: destination.countryHe,
        destinationCityEn: destination.cityEn,
        destinationCountryEn: destination.countryEn,
        destinationLat: destination.lat,
        destinationLng: destination.lng,
      }
    : cityCheck.ok && city
      ? { destinationCity: city, destinationCountry: countryText.trim() }
      : null;

  let view: {
    question: string;
    hint?: string;
    next?: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean };
    onSkip?: () => void;
    status?: ReactNode;
    content: ReactNode;
  };
  if (step === 1) {
    view = {
      question: WIZARD_TEXTS.questions[1],
      hint: WIZARD_TEXTS.destinationHint,
      next: { label: WIZARD_TEXTS.next, onClick: nextFromCity },
      content: (
        <>
          {restored && (
            <div className="wizard-restored">
              <p>{WIZARD_TEXTS.restored}</p>
              <button
                type="button"
                className="btn btn-ghost btn-sm wizard-restart"
                onClick={() => askToConfirm('restart')}
              >
                {WIZARD_TEXTS.restart}
              </button>
            </div>
          )}
          {confirming && (
            <InlineConfirm
              text={
                confirming === 'cancel' ? WIZARD_TEXTS.confirmCancel : WIZARD_TEXTS.confirmRestart
              }
              yes={
                confirming === 'cancel'
                  ? WIZARD_TEXTS.confirmCancelYes
                  : WIZARD_TEXTS.confirmRestartYes
              }
              onYes={confirming === 'cancel' ? leave : restart}
              onNo={dismissConfirm}
            />
          )}
          <CityStep
            cityText={cityText}
            countryText={countryText}
            picked={destination}
            showCountry={searchUnavailable && !destination}
            error={cityError}
            countryMissing={countryMissing()}
            onCityText={(text) => {
              setCityText(text);
              setCityError(null);
            }}
            onCountryText={(text) => {
              setCountryText(text);
              setCityError(null);
            }}
            onPick={handleDestinationPick}
            onUnavailable={setSearchUnavailable}
          />
        </>
      ),
    };
  } else if (step === 2) {
    view = {
      question: WIZARD_TEXTS.questions[2],
      next: { label: WIZARD_TEXTS.next, onClick: nextFromDates },
      content: <DatesStep draft={draft} error={datesError} onChange={update} />,
    };
  } else if (step === 3) {
    view = {
      question: WIZARD_TEXTS.questions[3],
      // Required, so not before its options are here (step 4 is optional and stays active).
      next: {
        label: WIZARD_TEXTS.next,
        onClick: nextFromWho,
        disabled: optionsState.status !== 'ready',
      },
      content: (
        <OptionsGate state={optionsState} onRetry={retryOptions}>
          {(options) => (
            <WhoStep
              available={options.purposes}
              purposes={draft.purposes}
              error={whoError}
              firstRef={firstWhoRef}
              onWho={(who) => {
                update({ purposes: selectWho(draft.purposes, who) });
                setWhoError(null);
              }}
              onToggle={(key) => update({ purposes: toggleKey(draft.purposes, key) })}
            />
          )}
        </OptionsGate>
      ),
    };
  } else if (step === 4) {
    view = {
      question: WIZARD_TEXTS.questions[4](city),
      hint: WIZARD_TEXTS.discoverHint,
      next: { label: WIZARD_TEXTS.next, onClick: () => advance() },
      onSkip: draft.interests.length === 0 ? () => advance() : undefined,
      content: (
        <OptionsGate state={optionsState} onRetry={retryOptions}>
          {(options) => (
            <DiscoverStep
              cards={discoverCards(options.interests)}
              interests={draft.interests}
              onChange={(interests) => update({ interests })}
            />
          )}
        </OptionsGate>
      ),
    };
  } else {
    const who = whoOf(draft.purposes);
    const summary: SummaryRow[] = [
      {
        step: 1,
        label: WIZARD_TEXTS.summaryDestination,
        value: [city, country].filter(Boolean).join(', '),
      },
      {
        step: 2,
        label: WIZARD_TEXTS.summaryDates,
        value: summaryDates(draft.startDate, draft.endDate),
      },
      {
        step: 3,
        label: WIZARD_TEXTS.summaryWho,
        value: shortList([
          ...(who ? [WHO_LABELS[who]] : []),
          ...draft.purposes.filter((key) => !isWho(key)).map(purposeLabel),
        ]),
      },
      {
        step: 4,
        label: WIZARD_TEXTS.summaryInterests,
        value:
          draft.interests.length > 0
            ? shortList(draft.interests.map(interestLabel))
            : WIZARD_TEXTS.summaryNoInterests,
      },
    ];
    view = {
      question: WIZARD_TEXTS.questions[5],
      next: {
        label: saving ? WIZARD_TEXTS.saving : WIZARD_TEXTS.build,
        onClick: () => void save(),
        busy: saving,
        disabled: hotelLoading,
      },
      status: saveError && (
        <p className="wizard-error" role="alert">
          {saveError}
        </p>
      ),
      content: (
        <HotelStep
          hotelName={hotelName}
          picked={pickedHotel}
          address={hotelAddress}
          error={hotelError}
          notice={hotelNotice}
          loading={hotelLoading}
          near={hotelSearchCenter({ picked: destination, unchanged: false })}
          notes={draft.notes}
          summary={summary}
          disabled={saving}
          onHotelName={(text) => {
            setHotelName(text);
            hotelCityRef.current = currentCityKey();
            setHotelError(null);
            setHotelNotice(null);
          }}
          onPick={(hotel) => {
            setPickedHotel(hotel);
            hotelCityRef.current = currentCityKey();
            // The picked hotel's own address is used; a typed one is for a typed name only.
            if (hotel) setHotelAddress('');
          }}
          onAddress={setHotelAddress}
          onLoadingChange={setHotelLoading}
          onNotes={(notes) => update({ notes })}
          onEdit={editStep}
        />
      ),
    };
  }

  return (
    <>
      <AppHeader />
      <main className="wizard-page" dir="rtl">
        {/* One shell for every step (it stays mounted, so it sees each step change). */}
        <WizardShell
          step={step}
          question={view.question}
          hint={view.hint}
          context={step > 1 && imageTrip ? <WizardDestination trip={imageTrip} /> : undefined}
          next={view.next}
          onSkip={view.onSkip}
          status={view.status}
          onBack={handleBack}
          backLabel={step === 1 ? WIZARD_TEXTS.cancel : WIZARD_TEXTS.back}
        >
          {view.content}
        </WizardShell>
      </main>
    </>
  );
}

/** Step 1: the city search (or a typed city and country while the search is down). */
function CityStep(props: {
  cityText: string;
  countryText: string;
  picked: CanonicalDestination | null;
  showCountry: boolean;
  error: string | null;
  countryMissing: boolean;
  onCityText: (text: string) => void;
  onCountryText: (text: string) => void;
  onPick: (picked: CanonicalDestination | null) => void;
  onUnavailable: (unavailable: boolean) => void;
}) {
  const errorId = useId();
  const noteId = useId();
  const cityInvalid = props.error !== null && !props.countryMissing;
  return (
    <>
      <div className={`wizard-field${cityInvalid ? ' is-invalid' : ''}`}>
        <label htmlFor="wizard-city" className="sr-only">
          {DESTINATION_TEXTS.label}
        </label>
        <div className="wizard-search">
          <SearchIcon size={20} className="wizard-search-icon" />
          <DestinationAutocomplete
            id="wizard-city"
            value={props.cityText}
            onChange={props.onCityText}
            onPick={props.onPick}
            onUnavailable={props.onUnavailable}
            // Back on this step with a city: it is still picked (no new search).
            initiallyPicked={props.picked !== null}
            describedBy={
              [cityInvalid ? errorId : '', props.showCountry ? noteId : '']
                .filter(Boolean)
                .join(' ') || undefined
            }
            placeholder={WIZARD_TEXTS.cityPlaceholder}
          />
        </div>
        {props.picked && (
          <p className="wizard-picked">
            <CheckIcon size={16} />
            <span className="sr-only">{DESTINATION_TEXTS.picked} </span>
            <bdi>{props.picked.countryHe}</bdi>
          </p>
        )}
        {props.showCountry && (
          <p id={noteId} className="wizard-note">
            {DESTINATION_TEXTS.fallbackNote}
          </p>
        )}
        {cityInvalid && (
          <p id={errorId} className="wizard-error" role="alert">
            {props.error}
          </p>
        )}
      </div>

      {props.showCountry && (
        <div className={`wizard-field${props.countryMissing && props.error ? ' is-invalid' : ''}`}>
          <label htmlFor="wizard-country" className="wizard-label">
            {DESTINATION_TEXTS.countryLabel}
          </label>
          <input
            id="wizard-country"
            type="text"
            maxLength={100}
            autoComplete="off"
            value={props.countryText}
            onChange={(e) => props.onCountryText(e.target.value)}
            aria-invalid={(props.countryMissing && props.error !== null) || undefined}
            aria-describedby={
              props.countryMissing && props.error ? `${errorId}-country` : undefined
            }
          />
          {props.countryMissing && props.error && (
            <p id={`${errorId}-country`} className="wizard-error" role="alert">
              {props.error}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** Step 2: the two dates as one control, the trip length, and the optional flight times. */
function DatesStep({
  draft,
  error,
  onChange,
}: {
  draft: WizardDraft;
  error: FieldError | null;
  onChange: (patch: Partial<WizardDraft>) => void;
}) {
  const legendId = useId();
  const errorId = useId();
  const flightsId = useId();
  const [flightsWanted, setFlightsWanted] = useState(
    Boolean(draft.arrivalTime || draft.departureTime),
  );
  const days = tripLength(draft.startDate, draft.endDate);
  const invalid = (field: FieldError['field']) => error?.field === field;
  const described = (field: FieldError['field']) => (invalid(field) ? errorId : undefined);
  const dateError = error && (error.field === 'startDate' || error.field === 'endDate');
  const timeError = error && !dateError;

  // A time error is in the flight section: it stays open so the field can take focus.
  const flightsOpen = flightsWanted || Boolean(timeError);

  return (
    <>
      <fieldset className="wizard-fieldset" aria-labelledby={legendId}>
        <legend id={legendId} className="wizard-label">
          {WIZARD_TEXTS.datesLegend}
        </legend>
        <div className={`wizard-pair${dateError ? ' is-invalid' : ''}`}>
          <label className="wizard-pair-cell" htmlFor="wizard-startDate">
            <span className="wizard-pair-label">{WIZARD_TEXTS.start}</span>
            <input
              id="wizard-startDate"
              type="date"
              value={draft.startDate}
              max={draft.endDate || undefined}
              onChange={(e) => onChange({ startDate: e.target.value })}
              aria-invalid={invalid('startDate') || undefined}
              aria-describedby={described('startDate')}
            />
          </label>
          <label className="wizard-pair-cell" htmlFor="wizard-endDate">
            <span className="wizard-pair-label">{WIZARD_TEXTS.end}</span>
            <input
              id="wizard-endDate"
              type="date"
              value={draft.endDate}
              min={draft.startDate || undefined}
              onChange={(e) => onChange({ endDate: e.target.value })}
              aria-invalid={invalid('endDate') || undefined}
              aria-describedby={described('endDate')}
            />
          </label>
        </div>
        {dateError && (
          <p id={errorId} className="wizard-error" role="alert">
            {error.message}
          </p>
        )}
        <p className="wizard-length" aria-live="polite">
          {days !== null && (
            <>
              <CalendarIcon size={16} aria-hidden="true" />
              {tripLengthText(days)}
            </>
          )}
        </p>
      </fieldset>

      <div className="wizard-flights">
        <button
          type="button"
          className="wizard-disclosure"
          aria-expanded={flightsOpen}
          aria-controls={flightsId}
          onClick={() => setFlightsWanted(!flightsOpen)}
        >
          <span>
            {WIZARD_TEXTS.flightsToggle}{' '}
            <span className="wizard-optional">{WIZARD_TEXTS.optional}</span>
          </span>
          <ChevronLeftIcon size={18} className="wizard-disclosure-mark" aria-hidden="true" />
        </button>
        <div id={flightsId} hidden={!flightsOpen}>
          <p className="wizard-hint-small">{WIZARD_TEXTS.flightsHint}</p>
          <div className={`wizard-pair${timeError ? ' is-invalid' : ''}`}>
            <label className="wizard-pair-cell" htmlFor="wizard-arrivalTime">
              <span className="wizard-pair-label">{WIZARD_TEXTS.arrival}</span>
              <input
                id="wizard-arrivalTime"
                type="time"
                step={300}
                value={draft.arrivalTime}
                onChange={(e) => onChange({ arrivalTime: e.target.value })}
                aria-invalid={invalid('arrivalTime') || undefined}
                aria-describedby={described('arrivalTime')}
              />
            </label>
            <label className="wizard-pair-cell" htmlFor="wizard-departureTime">
              <span className="wizard-pair-label">{WIZARD_TEXTS.departure}</span>
              <input
                id="wizard-departureTime"
                type="time"
                step={300}
                value={draft.departureTime}
                onChange={(e) => onChange({ departureTime: e.target.value })}
                aria-invalid={invalid('departureTime') || undefined}
                aria-describedby={described('departureTime')}
              />
            </label>
          </div>
          {timeError && (
            <p id={errorId} className="wizard-error" role="alert">
              {error.message}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

/** The options of steps 3 and 4: a skeleton while loading, an error with "נסו שוב". */
function OptionsGate({
  state,
  onRetry,
  children,
}: {
  state: OptionsState;
  onRetry: () => void;
  children: (options: TripOptions) => ReactNode;
}) {
  if (state.status === 'ready') return <>{children(state.options)}</>;
  if (state.status === 'error') {
    return (
      <div className="wizard-options-error" role="alert">
        <p>{WIZARD_TEXTS.optionsFailed}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
          {WIZARD_TEXTS.retry}
        </button>
      </div>
    );
  }
  return (
    <div className="wizard-options-skeleton" role="status">
      <span className="sr-only">{WIZARD_TEXTS.optionsLoading}</span>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="skeleton" aria-hidden="true" />
      ))}
    </div>
  );
}

/** Step 3: one required "who" (2x2 radio tiles), and the other purposes folded below. */
function WhoStep(props: {
  available: readonly string[];
  purposes: readonly string[];
  error: string | null;
  firstRef: Ref<HTMLInputElement>;
  onWho: (who: WhoPurpose) => void;
  onToggle: (key: string) => void;
}) {
  const legendId = useId();
  const errorId = useId();
  const moreId = useId();
  const who = whoOf(props.purposes);
  const tiles = WHO_PURPOSES.filter((key) => props.available.includes(key));
  const more = morePurposes(props.available);
  const moreChosen = props.purposes.filter((key) => !isWho(key) && more.includes(key)).length;
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <>
      <fieldset
        className="wizard-fieldset"
        aria-labelledby={legendId}
        aria-describedby={props.error ? errorId : undefined}
      >
        <legend id={legendId} className="sr-only">
          {WIZARD_TEXTS.whoLegend}
        </legend>
        <div className="wizard-who-grid">
          {tiles.map((key, index) => (
            <ChoiceCard
              key={key}
              type="radio"
              name="wizard-who"
              value={key}
              checked={who === key}
              onChange={() => props.onWho(key)}
              icon={WHO_ICONS[key]}
              label={WHO_LABELS[key]}
              inputRef={index === 0 ? props.firstRef : undefined}
            />
          ))}
        </div>
        {props.error && (
          <p id={errorId} className="wizard-error" role="alert">
            {props.error}
          </p>
        )}
      </fieldset>

      {more.length > 0 && (
        <div className="wizard-fold">
          <button
            type="button"
            className="wizard-disclosure"
            aria-expanded={moreOpen}
            aria-controls={moreId}
            onClick={() => setMoreOpen(!moreOpen)}
          >
            <span>
              {WIZARD_TEXTS.more} <span className="wizard-optional">{WIZARD_TEXTS.optional}</span>
              {!moreOpen && moreChosen > 0 && (
                <span className="wizard-count"> · {WIZARD_TEXTS.selected(moreChosen)}</span>
              )}
            </span>
            <ChevronLeftIcon size={18} className="wizard-disclosure-mark" aria-hidden="true" />
          </button>
          <fieldset id={moreId} className="wizard-chips" hidden={!moreOpen}>
            <legend className="sr-only">{WIZARD_TEXTS.more}</legend>
            {more.map((key) => (
              <Chip
                key={key}
                name="wizard-purpose"
                value={key}
                checked={props.purposes.includes(key)}
                onChange={() => props.onToggle(key)}
                label={purposeLabel(key)}
              />
            ))}
          </fieldset>
        </div>
      )}
    </>
  );
}

/** Step 4: cards (multi-select); a picked card opens its chips right under it. */
function DiscoverStep(props: {
  cards: DiscoverCard[];
  interests: readonly string[];
  onChange: (interests: string[]) => void;
}) {
  // The cards' own checkboxes, to take the focus when a card closes under it.
  const cardInputs = useRef(new Map<string, HTMLInputElement>());

  function toggleChip(card: DiscoverCard, key: string) {
    const closes = chipClosesCard(card, props.interests, key);
    props.onChange(toggleKey(props.interests, key));
    // The chip (and its whole row) disappears: focus its card, not the page.
    if (closes) cardInputs.current.get(card.key)?.focus();
  }

  return (
    <fieldset className="wizard-fieldset wizard-discover">
      <legend className="sr-only">{WIZARD_TEXTS.discoverLegend}</legend>
      {props.cards.map((card) => {
        const selected = isCardSelected(card, props.interests);
        return (
          <div key={card.key} className={`wizard-discover-card${selected ? ' is-open' : ''}`}>
            <ChoiceCard
              type="checkbox"
              variant="row"
              name="wizard-card"
              value={card.key}
              checked={selected}
              onChange={() => props.onChange(toggleCard(card, props.interests))}
              icon={CARD_ICONS[card.key] ?? <PlusIcon size={22} />}
              label={card.label}
              inputRef={(element) => {
                if (element) cardInputs.current.set(card.key, element);
                else cardInputs.current.delete(card.key);
              }}
            />
            {selected && showsChips(card) && (
              <fieldset className="wizard-chips">
                <legend className="sr-only">{WIZARD_TEXTS.chipsLabel(card.label)}</legend>
                {card.interests.map((key) => (
                  <Chip
                    key={key}
                    name="wizard-interest"
                    value={key}
                    checked={props.interests.includes(key)}
                    onChange={() => toggleChip(card, key)}
                    label={interestLabel(key)}
                  />
                ))}
              </fieldset>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

/** A short inline confirm (as in "מחק טיול"): the safe choice takes the focus. */
function InlineConfirm(props: { text: string; yes: string; onYes: () => void; onNo: () => void }) {
  const textId = useId();
  return (
    <div className="wizard-confirm" role="group" aria-labelledby={textId}>
      <p id={textId}>{props.text}</p>
      <div className="wizard-confirm-actions">
        <button type="button" className="btn btn-danger btn-sm" onClick={props.onYes}>
          {props.yes}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={props.onNo}>
          {WIZARD_TEXTS.confirmNo}
        </button>
      </div>
    </div>
  );
}

/** Step 5: the hotel (required), its address, notes, and the trip summary. */
function HotelStep(props: {
  hotelName: string;
  picked: SelectedHotel | null;
  address: string;
  error: string | null;
  notice: string | null;
  /** A picked hotel's details are loading. */
  loading: boolean;
  near: { lat: number; lng: number } | null;
  notes: string;
  summary: SummaryRow[];
  disabled: boolean;
  onHotelName: (text: string) => void;
  onPick: (hotel: SelectedHotel | null) => void;
  onAddress: (address: string) => void;
  onLoadingChange: (loading: boolean) => void;
  onNotes: (notes: string) => void;
  onEdit: (step: WizardStep) => void;
}) {
  const errorId = useId();
  const counterId = useId();
  const summaryId = useId();
  // Not while a picked hotel loads (it is not a typed one; no flicker of the field).
  const typedHotel = !props.picked && !props.loading && props.hotelName.trim() !== '';
  const showCounter = props.notes.length >= NOTES_COUNTER_FROM;

  return (
    <>
      <div className={`wizard-field${props.error ? ' is-invalid' : ''}`}>
        <label htmlFor="wizard-hotel" className="sr-only">
          {WIZARD_TEXTS.hotelLabel}
        </label>
        <div className="wizard-search">
          <SearchIcon size={20} className="wizard-search-icon" />
          <HotelAutocomplete
            id="wizard-hotel"
            value={props.hotelName}
            onChange={props.onHotelName}
            onSelect={props.onPick}
            // Back on this step with a picked hotel: it is still picked.
            initiallySelected={props.picked !== null}
            near={props.near}
            disabled={props.disabled}
            placeholder={WIZARD_TEXTS.hotelPlaceholder}
            onDetailsLoadingChange={props.onLoadingChange}
          />
        </div>
        {props.picked && (
          <p className="wizard-picked">
            <CheckIcon size={16} />
            <span className="sr-only">{DESTINATION_TEXTS.picked} </span>
            <bdi>{props.picked.address || props.picked.name}</bdi>
          </p>
        )}
        {props.notice && (
          <p className="wizard-note" role="status">
            {props.notice}
          </p>
        )}
        {props.error && (
          <p id={errorId} className="wizard-error" role="alert">
            {props.error}
          </p>
        )}
      </div>

      {typedHotel && (
        <div className="wizard-field">
          <label htmlFor="wizard-hotel-address" className="wizard-label">
            {WIZARD_TEXTS.hotelAddress}{' '}
            <span className="wizard-optional">{WIZARD_TEXTS.optional}</span>
          </label>
          <input
            id="wizard-hotel-address"
            type="text"
            autoComplete="off"
            value={props.address}
            onChange={(e) => props.onAddress(e.target.value)}
            disabled={props.disabled}
          />
        </div>
      )}

      <div className="wizard-field">
        <label htmlFor="wizard-notes" className="wizard-label">
          {WIZARD_TEXTS.notes} <span className="wizard-optional">{WIZARD_TEXTS.optional}</span>
        </label>
        <textarea
          id="wizard-notes"
          rows={2}
          maxLength={NOTES_MAX_LENGTH}
          value={props.notes}
          onChange={(e) => props.onNotes(e.target.value)}
          disabled={props.disabled}
          aria-describedby={showCounter ? counterId : undefined}
        />
        {showCounter && (
          <p id={counterId} className="wizard-counter">
            {props.notes.length}/{NOTES_MAX_LENGTH}
          </p>
        )}
      </div>

      <section className="wizard-summary" aria-labelledby={summaryId}>
        <h2 id={summaryId} className="wizard-label">
          {WIZARD_TEXTS.summaryLegend}
        </h2>
        <ul className="wizard-summary-list">
          {props.summary.map((row) => (
            <li key={row.step}>
              <button
                type="button"
                className="wizard-summary-row"
                onClick={() => props.onEdit(row.step)}
                disabled={props.disabled}
              >
                <span className="wizard-summary-label">{row.label}</span>
                <bdi className="wizard-summary-value">{row.value}</bdi>
                <span className="sr-only">, {WIZARD_TEXTS.edit}</span>
                <PencilIcon size={16} className="wizard-summary-edit" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

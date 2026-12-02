import 'package:campus_navigation/features/map/domain/entities/map_renderer_type.dart';

/// Build settings for the private University review web build
/// (`scripts/build_review_web.sh`), prepared 1 Dec 2026.
///
/// Every value defaults to today's behaviour, so normal and store builds are
/// unaffected unless a build passes `--dart-define` deliberately.
abstract final class ReviewConfig {
  /// True only in the private University review build. Shows the review
  /// banner with links to the other two products.
  static const bool isReviewEnvironment = bool.fromEnvironment(
    'REVIEW_ENVIRONMENT',
  );

  /// Whether the University's campus map (and the overlays derived from it)
  /// may be shown. Defaults to true. The review build sets it to false until
  /// the University confirms the map may be included in the private review;
  /// the app then uses the Google/OpenStreetMap renderer only, and the build
  /// script also deletes the map files from the web output.
  static const bool universityMapEnabled = bool.fromEnvironment(
    'UNIVERSITY_MAP_ENABLED',
    defaultValue: true,
  );

  /// Live Transport for NSW departures. Always available outside the review
  /// build. In the review build they are available only when the build sets
  /// REVIEW_TFNSW_ENABLED=true (a TfNSW key is configured on the review Edge
  /// Functions); otherwise the app says so instead of showing an empty board.
  static const bool _reviewTfnswEnabled = bool.fromEnvironment(
    'REVIEW_TFNSW_ENABLED',
  );
  static bool get liveDeparturesAvailable =>
      !isReviewEnvironment || _reviewTfnswEnabled;
  static const String liveDeparturesUnavailableNotice =
      'Live departures are not available in this review environment: no '
      'Transport for NSW key is configured. Directions still work.';

  /// Review hosts of the sibling products, for the banner links.
  static const String syllabusSyncUrl = String.fromEnvironment(
    'REVIEW_SYLLABUS_SYNC_URL',
  );
  static const String syllaUrl = String.fromEnvironment('REVIEW_SYLLA_URL');

  /// The renderer the app may actually use: the campus (University) map is
  /// replaced by Google/OpenStreetMap while [universityMapEnabled] is false.
  static MapRendererType allowedRenderer(MapRendererType requested) =>
      universityMapEnabled ? requested : MapRendererType.google;

  /// Onboarding copy used when the University campus map is withheld, so the
  /// slide doesn't advertise a map the build doesn't contain. English only:
  /// only the private review build withholds the map.
  static const String onboardingMapTitleWithoutCampusMap = 'Campus map';
  static const String onboardingMapBodyWithoutCampusMap =
      'Find buildings, services and walking routes on the map.';

  /// Disclaimer adapted from the wording Macquarie Commercialisation suggested
  /// (1 Dec 2026), matched to what this build actually shows: the campus-map
  /// sentence appears only when the University map is included. It states
  /// independence and ownership; it is not permission to reproduce
  /// University material.
  static String get disclaimer => [
    'Campus Navigation is an independent project created to assist students, '
        'staff and visitors with campus navigation. It is not affiliated with, '
        'endorsed by, sponsored by, or officially connected to Macquarie '
        'University or any of its subsidiaries.',
    if (universityMapEnabled)
      'Campus map graphics, building names and associated trademarks remain '
          'the intellectual property of Macquarie University.'
    else
      'Building names and associated trademarks remain the property of '
          'Macquarie University.',
    'Map data © OpenStreetMap contributors; map imagery © Google, where shown.',
  ].join(' ');

  /// Approved independence wording (provisional pending written confirmation).
  static const String independenceStatement =
      'Syllabus Sync, Sylla and Campus Navigation are independently developed '
      'and are not officially affiliated with, endorsed by, or operated by '
      'Macquarie University.';
}

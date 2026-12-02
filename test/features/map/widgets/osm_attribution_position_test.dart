import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:campus_navigation/app/l10n/generated/app_localizations.dart';
import 'package:campus_navigation/features/map/presentation/widgets/google/desktop_map_fallback_view.dart';

/// Regression: the "© OpenStreetMap contributors" credit (required by the
/// ODbL) was positioned 12 px from the bottom of the map, underneath the
/// floating navigation island, so nobody could see it. It must sit above
/// whatever bottom inset the shell reports.
void main() {
  testWidgets('OSM credit sits above the navigation island', (tester) async {
    const navInset = 96.0;
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: MediaQuery(
            data: const MediaQueryData(
              size: Size(800, 600),
              padding: EdgeInsets.only(bottom: navInset),
            ),
            child: Scaffold(
              body: DesktopMapFallbackView(
                searchResults: const [],
                searchQuery: '',
                selectedBuilding: null,
                route: null,
                currentLocation: null,
                locationCenterRequestToken: 0,
                isNavigating: false,
                onSelectBuilding: (_) {},
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();

    final credit = find.text('© OpenStreetMap contributors');
    expect(credit, findsOneWidget);
    final screenBottom = tester.getSize(find.byType(Scaffold)).height;
    expect(
      tester.getBottomLeft(credit).dy,
      lessThan(screenBottom - navInset),
      reason: 'the credit must clear the navigation island',
    );
  });
}

# Activity migration fixtures

The `activity-v1-*.json` files were generated from the original domain implementation at commit `6fb51b6df6baa17089ec401f56aaf0fee657ed31` (the 0.1.1 course game). They are synthetic test gardens named “迁移测试”, not real player exports.

They cover a completed 180-second session awaiting acknowledgement, a progressed stage garden with a running session, the late farewell phase, a fully elapsed but unsettled session, and an aborted 120-second session. The original validator accepted each file before it was captured.

These immutable schema 1 inputs make the schema 2 migration tests independent of the current save constructor. The application must validate their old invariants first, preserve historical duration and payment markers, and convert only the ongoing activity to the new 20-second clock.

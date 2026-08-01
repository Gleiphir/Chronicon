# Fixtures

Automated tests create minimal vaults and media in temporary directories so they
do not write to this repository. The complete binary acceptance corpus still
needs user-owned camera samples because synthetic files do not faithfully carry
vendor RAW previews, Apple ContentIdentifier pairs, or embedded Motion Photo XMP.

The acceptance corpus must eventually include:

- JPEG with EXIF offset and JPEG without an offset
- RAW with an embedded PreviewImage
- matching RAW and JPEG pair
- Google/Samsung embedded Motion Photo
- Apple still image and MOV pair sharing ContentIdentifier
- ordinary video, corrupt media, and media without EXIF
- non-ASCII and long paths

Original fixtures must be small, redistributable, and contain no private GPS or
other personal metadata before they are committed.

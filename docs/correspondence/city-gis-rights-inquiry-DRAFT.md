# DRAFT: City of Sioux Falls GIS rights inquiry (for Carson to send)

_Status: in Carson's Gmail drafts, not sent (2026-11-06). Carson reviews it and presses send. Addressed to cityofsfgis@siouxfalls.gov, the "Contact Civic Analytics" address on the City's Civic Analytics page. Sender changed to DeYoung Roofing at Carson's direction, because DeYoung Technologies LLC is not registered yet._

---

**Subject:** Reuse terms for City of Sioux Falls GIS data in a contractor roofing application

Dear Civic Analytics Division,

DeYoung Roofing is a roofing business in Sioux Falls. It is building Rooftec, a contractor-only software tool for keeping a job file per roofing project and screening jobs by address. Our own crew will be the first user; other contractors may subscribe later. We are writing because the license text on the City's GIS layers and on the City's open-data hub do not agree, and we want to use your data correctly and credit the City wherever it appears.

**Datasets we are asking about**

- Address points: Data/Property/MapServer/0
- Parcels: Data/Property/MapServer/1 (we will not use the owner name or owner mailing address fields)
- Structures: Data/Property/MapServer/3
- Building Footprints: Data/Property/MapServer/5, including NUMBERSTORIES, GROUNDELEVATION and BUILDINGTOPELEVATION
- Building Permits: Data/Community/MapServer/3 (we will not use the contractor_name field)
- City Limits: Data/Community/MapServer/4
- Building Wireframe: Data/Community/MapServer/66 (acquisition date June 2023)
- Address photos linked from the Address layer's DISPLAY field at gis.siouxfalls.gov/data/addressphotos/
- The two public geocoding services: AddressLocators/cityofsf_addresspointlocator and AddressLocators/cityofsf_addresslocator
- The City's older orthoimagery tile services, and the "Imagery" and "Elevation" folders on the City's ArcGIS server that require a sign-in

**Licensing (questions 1 to 7 matter most)**

The layer descriptions for the map layers above name the "Creative Commons Attribution 4.0 United States" license, but the link goes to the international CC BY 4.0 license, and we understand CC BY 4.0 has no United States version. The descriptions end with "This data is not intended for use in mapping products for resale," and the Building Wireframe description adds that the data "should not be solely relied upon for any decision making." The Address and City Limits descriptions also name the Minnehaha County GIS Office. The City's open-data hub item that we found for this data (ArcGIS Online item 73b11d64ccc44fdd84d4ac7446676813) lists CC BY 4.0 International without the resale sentence. The geocoding services and the address photos show no license text that we could find.

1. Is the international CC BY 4.0 the license for the Building Permits layer, as the hub lists? Which CC BY version applies to each of the other datasets?
2. Does "not intended for use in mapping products for resale" cover a contractor's own per-property lookups inside software sold to contractors? Does the answer differ between use by our own crew and use by other contractors who subscribe?
3. What does "should not be solely relied upon for any decision making" require of a product that shows the data: a disclaimer, a date-of-data note, or something else?
4. Are the Building Footprints and the Building Wireframe open data under the same terms as the other layers?
5. Do any third parties hold rights we should clear separately, such as the Minnehaha County GIS Office named on two layers, Lincoln County for its portion of the city, or the consultant that supplied the footprints (99,326 of 100,308 polygons carry CAPTUREMETH "Consultant Deliverable")?
6. What attribution wording and placement does the City prefer on screens, in printed proposals and on exported files, and how should we note changes we make to the data?
7. Does the City have a standard data-use agreement? We would be glad to sign one.

**Intended uses (please answer each separately)**

8. Displaying City data in the tool, with attribution.
9. Storing or caching records and geometry in our own database and refreshing them on a schedule. In particular, may permit rows be stored per property, or only displayed?
10. Computing derived values for internal screening estimates, such as footprint area and building height from the two elevation fields.
11. Showing City-derived facts to contractor users, and including those facts or map images in proposals and reports for their homeowner customers.
12. Letting a contractor keep City-derived facts in a completed job file after they stop using the tool.
13. Showing the address photos, either linked from the City-hosted URL or stored as copies, with the acquisition year displayed.
14. Using the two geocoding services for address search in the tool, and storing their results.
15. Caching tiles from the City's older orthoimagery services for display in the tool.

15a. We see the City's address points republished in the U.S. Department of Transportation's National Address Database, which names the City as the address authority and describes itself as public domain, and the City's address points and building footprints shared through Esri's Community Maps program under CC BY 4.0, credited to the City. Does the City regard those published copies as reusable on those terms, including storage and display inside software sold to contractors? If not, which terms govern them?

**Access and refresh**

16. What access route do you prefer for ongoing use: the REST services, a bulk download, or a data-use agreement? The services return at most 1,000 records per query.
17. How often does the Building Permits layer refresh, and how often do the other layers refresh? We found no published schedule for the GIS layers. The building permit FAQ says the permit lookup site is updated every Sunday in the answer that links to the epldata report; does that schedule also apply to the Building Permits layer? On November 2, 2026, the latest apply, issue and finalize dates on that layer were all October 27, 2026.
18. What do the sign-in-only "Imagery" and "Elevation" folders on the City's ArcGIS server hold, and is access to them available to a local business?

**Permit history and field definitions (lower priority; forward to Building Services if better placed)**

19. The Building Permits description says history begins in September 2014. We see application dates from September 2014, but the earliest issue date is January 2015. Were earlier issued permits kept in another system?
20. The layer has 21,367 rows with WORKCLASS "Reshingle" but 21,264 distinct PERMITNUMBER values. What explains the difference?
21. What do the 11 PERMITSTATUS values mean, and does "Finaled" mean a final inspection passed? We found 78 Reshingle rows with status "Finaled" and no FINALIZEDATE.
22. Are stored dates local Sioux Falls calendar dates? The layer declares a fixed UTC-6 reference with no daylight saving adjustment, and some returned values fall exactly at midnight while others carry clock times.
23. On the Address layer, is YEARBUILT the original construction year of the primary structure, and where does the value come from?
24. What units and vertical datum apply to GROUNDELEVATION and BUILDINGTOPELEVATION? Do footprint polygons trace the wall line or the roof edge, and is a capture year available per footprint?

**Aerial imagery**

25. Esri's World Imagery Citations layer returns, over downtown Sioux Falls, a record named "Sioux Falls Sanborn 2026" whose description reads "City of Sioux Falls," with a date field of 20260421 and 0.0762 m resolution. If the City holds rights to that imagery, is a direct license for measurement use possible?

A short answer to questions 1 to 7 alone would be very helpful. We will credit the City of Sioux Falls in every output that uses its data. If another office should answer any of this, please tell us whom to contact. Thank you for your time.

Sincerely,

Carson DeYoung
DeYoung Roofing

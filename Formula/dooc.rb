class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.36"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.36/dooc-darwin-arm64.tar.gz"
      sha256 "af84ff0d78879fd0b8c154794f50e55f48731d2638a67093824fcd5b9bb0b54f"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.36/dooc-darwin-x64.tar.gz"
      sha256 "b1751ebdbb19d3c90829da8dbf2a78c3cbb5dafb79c17d5d1477fe985d4c09cb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.36/dooc-linux-arm64.tar.gz"
      sha256 "527a482543881bd9a758ac4df550bda13dddbfa6d0d2453419929765e2bf18a7"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.36/dooc-linux-x64.tar.gz"
      sha256 "1c9c04679b8e0407bb6d9b9adb16bdf3ddda3997459fe10e3745548c2e7b2edd"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
